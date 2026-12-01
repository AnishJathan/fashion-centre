import {expect,test} from '@playwright/test';

test('public privacy and account deletion work independently of a native app', async ({page}) => {
  let signedIn = false;
  let deletionRequests = 0;
  await page.route('**/api/auth/me', route => {
    if (route.request().method() === 'DELETE') {
      expect(signedIn).toBe(true);
      expect(route.request().postDataJSON()).toEqual({accountId:'fixture-shopper'});
      signedIn = false;
      deletionRequests++;
      return route.fulfill({status:202,json:{appleRevocation:'manual'}});
    }
    return route.fulfill(signedIn ? {json:{id:'fixture-shopper',firstName:'Taylor'}} : {status:401,json:{}});
  });
  await page.route('**/api/auth/sign-in/google/start', route => route.fulfill({
    json:{url:new URL('/api/auth/sign-in/google/browser?platform=web',route.request().url()).href},
  }));
  await page.route('**/api/auth/sign-in/google/browser?*', route => {
    signedIn = true;
    return route.fulfill({status:303,headers:{location:'/?signin=success#/login'}});
  });

  await page.goto('/privacy');
  await expect(page.getByRole('heading',{name:'Privacy policy',exact:true})).toBeVisible();
  await expect(page.getByText(/Pruna manages the copies/)).toBeVisible();
  await page.getByRole('link',{name:'Delete account',exact:true}).click();
  await page.getByRole('link',{name:'Sign in to delete your account'}).click();
  await page.getByRole('button',{name:'Continue with Google'}).click();
  await expect(page).toHaveURL(/\/delete-account$/);
  await expect(page.getByText('Signed in as Taylor.')).toBeVisible();
  await page.getByRole('button',{name:'Delete account',exact:true}).click();
  await page.getByRole('button',{name:'Cancel',exact:true}).click();
  expect(deletionRequests).toBe(0);
  await page.getByRole('button',{name:'Delete account',exact:true}).click();
  await page.getByRole('button',{name:'Confirm account deletion'}).click();
  await expect(page.getByRole('heading',{name:'Account deletion requested'})).toBeVisible();
  await expect(page.getByRole('link',{name:'Manage Sign in with Apple access'})).toBeVisible();
  expect(deletionRequests).toBe(1);
});

test('shopper reads their contact details, edits their name and signs out',async({page})=>{
  let name='Taylor', signedIn=true;
  await page.route(url=>url.pathname==='/api/auth/me',async route=>{
    if(!signedIn) return route.fulfill({status:401});
    if(route.request().method()==='POST'){
      const data=route.request().postDataJSON();
      expect(data.accountId).toBe('shopper');
      name=data.firstName;
      return route.fulfill({json:{firstName:name}});
    }
    expect(new URL(route.request().url()).searchParams.get('include')).toBe('contact');
    return route.fulfill({json:{id:'shopper',firstName:name,hasPhoto:true,phoneNumber:'+12025550123',email:'shopper@example.test'}});
  });
  await page.route('**/api/auth/logout',route=>{signedIn=false;return route.fulfill({status:204});});
  await page.goto('/#/profile');
  await expect(page.getByText('Phone number',{exact:true})).toBeVisible();
  await expect(page.getByText('+12025550123',{exact:true})).toBeVisible();
  await expect(page.getByText('Email',{exact:true})).toBeVisible();
  await expect(page.getByText('shopper@example.test',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Edit name'}).click();
  await page.getByLabel('Profile name').fill('Alex');
  await page.getByRole('button',{name:'Save name'}).click();
  await expect(page.getByRole('heading',{name:'Alex'})).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading',{name:'Alex'})).toBeVisible();
  await page.getByText('How do I change my delivery address or payment method?',{exact:true}).click();
  await expect(page.getByText(/Enter your address and payment details at that store/)).toBeVisible();
  await page.getByRole('button',{name:'Sign out',exact:true}).click();
  await expect(page.getByRole('link',{name:'Sign in or manage account'})).toBeVisible();
  await expect(page.getByRole('heading',{name:'Alex'})).toHaveCount(0);
  await expect(page.getByText('+12025550123',{exact:true})).toHaveCount(0);
  await expect(page.getByText('shopper@example.test',{exact:true})).toHaveCount(0);
});

test('account shows a missing phone number alongside a saved email',async({page})=>{
  await page.route(url=>url.pathname==='/api/auth/me',route=>
    route.fulfill({json:{id:'shopper',firstName:'Taylor',email:'shopper@example.test'}}));
  await page.goto('/#/profile');
  await expect(page.getByText('shopper@example.test',{exact:true})).toBeVisible();
  await expect(page.getByText('Not provided',{exact:true})).toBeVisible();
});

test('clearing browsing history requires confirmation and preserves followed stores',async({page})=>{
  await page.addInitScript(()=>{
    localStorage.setItem('fc.browsing.v1',JSON.stringify({products:['demo:shirt'],stores:['demo']}));
    localStorage.setItem('fc.followed',JSON.stringify(['demo']));
  });
  await page.goto('/#/profile');
  const clear = page.getByRole('button',{name:'Clear browsing history'});
  page.once('dialog',d=>d.dismiss());
  await clear.click();
  await expect(clear).toBeVisible();
  page.once('dialog',d=>d.accept());
  await clear.click();
  await expect(page.getByText('Browsing history cleared.',{exact:true})).toBeVisible();
  expect(await page.evaluate(()=>localStorage.getItem('fc.browsing.v1'))).toBeNull();
  expect(await page.evaluate(()=>localStorage.getItem('fc.followed'))).toBe('["demo"]');
});
