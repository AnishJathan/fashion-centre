import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {readFile, readdir} from 'node:fs/promises';
import {getPlatformProxy} from 'wrangler';
import worker from '../src/index.js';
import {checkoutLink} from '../src/marketplace.js';
import {digest,now} from '../src/http.js';
import {reserveTryOn} from '../src/try-on-limits.js';

let platform,env;
before(async()=>{
  platform=await getPlatformProxy({persist:false});
  env=platform.env;
  const migrations = new URL('../migrations/',import.meta.url);
  for (const file of (await readdir(migrations)).filter(name => name.endsWith('.sql')).sort()) {
    const schema = await readFile(new URL(file, migrations), 'utf8');
    for (const sql of schema.split(';').filter(s => s.trim())) await env.DB.prepare(sql).run();
  }
});
after(async()=>{await platform?.dispose();});
function route(path,init={}) {return worker.fetch(new Request('https://fashion.example'+path,init),env);}
const shop='fixture.myshopify.com',key='shop-fixture';
const line=(id,n=1)=>({variantKey:key+':gid://shopify/ProductVariant/'+id,quantity:n});

test('checkout contains exactly the selected merchant’s variants and quantities',()=>{
  assert.equal(checkoutLink(shop,[line(1),line(2,3),line(1)]),'https://fixture.myshopify.com/cart/1:2,2:3');
  assert.throws(()=>checkoutLink(shop,[{variantKey:'shop-other:gid://shopify/ProductVariant/1',quantity:1}]));
  assert.throws(()=>checkoutLink(shop,[line(1,0)]));
});

test('merchant readiness explains missing setup and product previews require a shop session', async () => {
  const readiness = await (await route('/api/merchant/shopify/readiness')).json();
  assert.equal(readiness.ready, false);
  assert.equal(readiness.connected, false);
  assert.ok(readiness.blockers.length);
  assert.equal((await route('/api/merchant/shopify/products')).status, 401);
});

test('published directory and checkout depend on merchant publication, unrelated sessions cannot publish',async()=>{
  await env.DB.prepare('INSERT INTO stores VALUES(?,?,1)').bind(shop,'Fixture').run();
  const directory=await (await route('/api/integrations/shopify/status')).json();
  assert.deepEqual(directory.shops.filter(s=>!s.preview),[{key,name:'Fixture'}]);
  const checkout=()=>route('/api/integrations/shopify/checkout/'+key,{method:'POST',body:JSON.stringify({lines:[line(123)]})});
  assert.equal((await (await checkout()).json()).url,'https://fixture.myshopify.com/cart/123:1');
  const publish=cookie=>route('/api/merchant/shopify/publish',{method:'POST',headers:{Cookie:cookie},body:'{"published":false}'});
  assert.equal((await publish('fc_session=shopper')).status,401);
  await env.DB.prepare('INSERT INTO sessions VALUES(?,?,?,?)').bind(await digest('merchant'),'shopify',shop,now()+60).run();
  assert.equal((await publish('fc_merchant=merchant')).status,200);
  assert.equal((await checkout()).status,404);
});

test('a locked Shopify storefront stays unpublished and the merchant session stays valid', async t => {
  const lockedShop = 'locked-shop.myshopify.com';
  const merchantCookie = 'fc_merchant=locked-store-owner';
  await env.DB.prepare('INSERT INTO stores VALUES(?,?,0)').bind(lockedShop, 'Locked Shop').run();
  await env.DB.prepare('INSERT INTO sessions VALUES(?,?,?,?)')
    .bind(await digest('locked-store-owner'), 'shopify', lockedShop, now() + 60).run();
  t.mock.method(globalThis, 'fetch', async address => {
    assert.equal(address, 'https://locked-shop.myshopify.com/api/2026-10/graphql.json');
    return Response.json({errors: [{message: 'Online Store channel is locked.'}]}, {status: 400});
  });

  const response = await route('/api/merchant/shopify/publish', {
    method: 'POST',
    headers: {Cookie: merchantCookie},
    body: '{"published":true}',
  });
  assert.equal(response.status, 409);
  assert.equal((await response.json()).code, 'shopify_storefront_locked');
  const store = await env.DB.prepare('SELECT published FROM stores WHERE shop=?').bind(lockedShop).first();
  assert.equal(store.published, 0);
  const session = await route('/api/auth/sign-in/shopify/me', {headers: {Cookie: merchantCookie}});
  assert.deepEqual(await session.json(), {shop: lockedShop});
});

test('anonymous photos and invalid uninstall requests fail before private data changes',async()=>{
  assert.equal((await route('/api/users/me/photo')).status,401);
  const result=await worker.fetch(new Request('https://fashion.example/api/merchant/shopify/webhook',{method:'POST',body:'{}'}),{...env,SHOPIFY_CLIENT_SECRET:'fixture'});
  assert.equal(result.status,401);
});

test('two mocked Shopify owners install, publish, check out separately and uninstall', async t => {
  const {createHmac} = await import('node:crypto');
  const origin = 'https://fashion.example';
  const secret = 'test-only-shopify-secret';
  const bindings = {...env, AUTH_PUBLIC_ORIGIN: origin, SHOPIFY_CLIENT_ID: 'fixture-client', SHOPIFY_CLIENT_SECRET: secret};
  const call = (path, init) => worker.fetch(new Request(origin + path, init), bindings);
  const merchants = ['test-amber', 'test-sand'];
  const storefront = {data: {products: {nodes: [], pageInfo: {hasNextPage: false, endCursor: null}}}};
  t.mock.method(globalThis, 'fetch', async address => {
    const url = new URL(address);
    assert.ok(merchants.some(handle => url.host === handle + '.myshopify.com'));
    if (url.pathname === '/admin/oauth/access_token') {
      return Response.json({access_token: 'mock', expires_in: 3600, associated_user: {account_owner: true}});
    }
    assert.equal(url.pathname, '/api/2026-10/graphql.json');
    return Response.json(storefront);
  });
  for (const handle of merchants) {
    const shop = handle + '.myshopify.com';
    const start = await call('/api/auth/sign-in/shopify/browser?platform=web&shop=' + shop);
    const auth = new URL(start.headers.get('Location'));
    assert.equal(auth.hostname, shop);
    const callback = new URLSearchParams({code:'mock', shop, state:auth.searchParams.get('state'), timestamp:String(now())});
    callback.sort();
    callback.set('hmac', createHmac('sha256', secret).update(callback.toString()).digest('hex'));
    const path = '/api/auth/sign-in/shopify/callback?' + callback;
    const headers = {Cookie:start.headers.getSetCookie()[0].split(';')[0]};
    const finish = await call(path, {headers});
    assert.match(finish.headers.get('Location'), /signin=success/);
    assert.equal((await call(path, {headers})).status, 400);
    const owner = finish.headers.getSetCookie().find(cookie => cookie.startsWith('fc_merchant=')).split(';')[0];
    const readiness = await (await call('/api/merchant/shopify/readiness', {headers:{Cookie:owner}})).json();
    assert.equal(readiness.connected, true);
    assert.equal(readiness.published, false);
    const preview = await call('/api/merchant/shopify/products', {headers:{Cookie:owner}});
    assert.equal(preview.status, 200);
    assert.equal((await preview.json()).shopKey, 'shop-' + handle);
    const publish = await call('/api/merchant/shopify/publish', {method:'POST', headers:{Cookie:owner}, body:JSON.stringify({published:true})});
    assert.equal(publish.status, 200);
    const response = await call('/api/integrations/shopify/checkout/shop-' + handle, {method:'POST', body:JSON.stringify({lines:[
      {variantKey:'shop-' + handle + ':gid://shopify/ProductVariant/123',quantity:2}
    ]})});
    assert.equal((await response.json()).url, 'https://' + shop + '/cart/123:2');
  }
  const directory = async () => (await (await call('/api/integrations/shopify/status')).json()).shops.filter(s => !s.preview).map(s => s.key);
  assert.deepEqual(await directory(), merchants.map(s => 'shop-' + s));
  const shop = merchants[0] + '.myshopify.com';
  const body = JSON.stringify({myshopify_domain:shop});
  const uninstall = await call('/api/merchant/shopify/webhook', {method:'POST', body, headers:{
    'X-Shopify-Topic':'app/uninstalled', 'X-Shopify-Shop-Domain':shop,
    'X-Shopify-Hmac-Sha256':createHmac('sha256',secret).update(body).digest('base64')
  }});
  assert.equal(uninstall.status, 204);
  assert.deepEqual(await directory(), ['shop-' + merchants[1]]);
});

test('Google native callback exchanges the code, verifies identity and creates a shopper session', async t => {
  const {generateKeyPair, exportJWK, SignJWT} = await import('jose');
  const {publicKey, privateKey} = await generateKeyPair('RS256');
  const jwk = {...await exportJWK(publicKey), kid:'test-key', alg:'RS256'};
  const origin = 'https://fashion.example';
  const client = 'test-google-client';
  const bindings = {...env, AUTH_PUBLIC_ORIGIN:origin, GOOGLE_CLIENT_ID:client, GOOGLE_CLIENT_SECRET:'test-only'};
  const call = (path, init) => worker.fetch(new Request(origin + path, init), bindings);
  const post = value => ({method:'POST', body:JSON.stringify(value)});
  const appReturn = 'fashioncentre-app://auth/complete';
  const start = await (await call('/api/auth/sign-in/google/start', post({platform:'native',returnTo:appReturn}))).json();
  assert.equal(new URL(start.url).searchParams.get('return'), appReturn);
  const browser = await worker.fetch(new Request(start.url), bindings);
  const google = new URL(browser.headers.get('Location'));
  assert.equal(google.searchParams.get('scope'), 'openid profile email');
  assert.equal(google.searchParams.get('prompt'), 'select_account');
  const binding = browser.headers.getSetCookie()[0].split(';')[0];
  const idToken = await new SignJWT({nonce:google.searchParams.get('nonce'),email:'google@example.test',email_verified:true})
    .setProtectedHeader({alg:'RS256', kid:jwk.kid}).setIssuer('https://accounts.google.com')
    .setSubject('fixture-subject').setAudience(client).setExpirationTime('5m').sign(privateKey);
  t.mock.method(globalThis, 'fetch', async (address, init) => {
    assert.equal(init.redirect, 'manual');
    if (String(address) === 'https://www.googleapis.com/oauth2/v3/certs') return Response.json({keys:[jwk]});
    assert.equal(String(address), 'https://oauth2.googleapis.com/token');
    const form = new URLSearchParams(init.body);
    assert.equal(await digest(form.get('code_verifier')), google.searchParams.get('code_challenge'));
    return Response.json({id_token:idToken});
  });
  const callback = await call('/api/auth/sign-in/google/callback?code=test-code&state=' + google.searchParams.get('state'), {headers:{Cookie:binding}});
  const returned = new URL(callback.headers.get('Location'));
  assert.equal(returned.origin, 'null');
  assert.equal(returned.protocol + '//' + returned.host + returned.pathname, appReturn);
  const finish = await call('/api/auth/sign-in/google/finish', post({grant:returned.searchParams.get('grant'), verifier:start.verifier}));
  assert.equal(finish.status, 204);
  const account = await call('/api/auth/me?include=contact', {headers:{Cookie:finish.headers.getSetCookie()[0].split(';')[0]}});
  assert.equal(account.status, 200);
  assert.equal((await account.json()).email, 'google@example.test');
});

test('account photo upload converts PNG to a private JPEG and isolates shoppers', async () => {
  const user = 'photo-test-user';
  const other = 'another-photo-test-user';
  for (const subject of [user, other]) {
    await env.DB.prepare('INSERT INTO users(id) VALUES(?)').bind(subject).run();
    await env.DB.prepare('INSERT INTO sessions VALUES(?,?,?,?)').bind(await digest(subject), 'google', subject, now()+60).run();
  }
  const headers = {Cookie:'fc_session=' + user};
  const photo = '/api/users/me/photo';
  assert.equal((await route(photo, {headers})).status, 404);
  const form = new FormData();
  const png = await readFile(new URL('../../mobile/assets/identity/google-g.png', import.meta.url));
  form.set('file', new Blob([png], {type:'image/png'}), 'fixture.png');
  const upload = await route(photo, {method:'POST', headers, body:form});
  assert.equal(upload.status, 200, await upload.text());
  assert.equal((await (await route('/api/auth/me', {headers})).json()).hasPhoto, true);
  const saved = await route(photo, {headers});
  assert.equal(saved.headers.get('Content-Type'), 'image/jpeg');
  assert.equal(saved.headers.get('Cache-Control'), 'no-store');
  assert.deepEqual([...new Uint8Array(await saved.arrayBuffer()).slice(0,3)], [255,216,255]);
  assert.equal((await route(photo, {headers:{Cookie:'fc_session=' + other}})).status, 404);
});

test('Style Analysis photos are private and independent of profile photos', async () => {
  const user = 'style-photo-test-user';
  const other = 'another-style-photo-user';

  for (const subject of [user, other]) {
    await env.DB.prepare('INSERT INTO users(id) VALUES(?)').bind(subject).run();
    await env.DB.prepare('INSERT INTO sessions VALUES(?,?,?,?)')
      .bind(await digest(subject), 'google', subject, now()+60).run();
  }

  const headers = {Cookie:'fc_session=' + user};
  const stylePhoto = '/api/users/me/style-analysis-photo';
  const profilePhoto = '/api/users/me/photo';

  const png = await readFile(
    new URL('../../mobile/assets/identity/google-g.png', import.meta.url)
  );

  const form = new FormData();
  form.set('file', new Blob([png], {type:'image/png'}), 'style.png');

  assert.equal((await route(stylePhoto, {headers})).status, 404);

  const upload = await route(stylePhoto, {
    method:'POST',
    headers,
    body:form
  });

  assert.equal(upload.status, 200, await upload.text());
  assert.equal((await route(stylePhoto, {method:'HEAD',headers})).status, 200);

  const saved = await route(stylePhoto, {headers});
  assert.equal(saved.status, 200);
  assert.equal(saved.headers.get('Content-Type'), 'image/jpeg');
  assert.equal(saved.headers.get('Cache-Control'), 'no-store');

  assert.deepEqual(
    [...new Uint8Array(await saved.arrayBuffer()).slice(0,3)],
    [255,216,255]
  );

  assert.equal(
    (await route(stylePhoto, {
      headers:{Cookie:'fc_session=' + other}
    })).status,
    404
  );

  // Removing the Style Analysis photo must not affect the profile photo.
  const profileForm = new FormData();
  profileForm.set('file', new Blob([png], {type:'image/png'}), 'profile.png');

  assert.equal((await route(profilePhoto, {
    method:'POST',
    headers,
    body:profileForm
  })).status, 200);

  const remove = await route(stylePhoto, {
    method:'DELETE',
    headers,
    body:JSON.stringify({accountId:user})
  });

  assert.equal(remove.status, 204);
  assert.equal((await route(stylePhoto, {method:'HEAD',headers})).status, 404);
  assert.equal((await route(profilePhoto, {method:'HEAD',headers})).status, 200);
});

test('preview directory lists both browsable sample catalogues without a merchant installation', async () => {
  const {shops} = await (await route('/api/integrations/shopify/status')).json();
  const samples = shops.filter(s => s.preview);
  assert.deepEqual(samples.map(s => s.key), ['mock','apparel']);
  for (const {key,name} of samples) {
    const response = await route('/api/integrations/shopify/catalogue/' + key);
    assert.equal(response.status, 200);
    const catalogue = await response.json();
    assert.equal(catalogue.shopName, name);
    assert.ok(catalogue.products.length > 0);
    assert.ok(catalogue.products.every(p => p.key.startsWith(key + ':') && p.variants.length > 0));
    assert.equal((await route('/api/integrations/shopify/checkout/' + key, {method:'POST'})).status,404);
  }
});

test('saved gallery photo and a garment generate an owner-only job and JPEG result', async t => {
  const subject='gallery-fixture', cookie='gallery-session';
  await env.DB.prepare('INSERT INTO users(id) VALUES(?)').bind(subject).run();
  await env.DB.prepare('INSERT INTO sessions VALUES(?,?,?,?)').bind(await digest(cookie),'google',subject,now()+180).run();
  const bindings={...env,PRUNA_API_KEY:'test',TRY_ON_ACCOUNT_LIMIT:'1'};
  const call=(path,init={})=>worker.fetch(new Request('https://fashion.example'+path,{...init,headers:{Cookie:'fc_session='+cookie,...init.headers}}),bindings);
  const photoPath='/api/users/me/photo';
  assert.equal((await call(photoPath,{method:'HEAD'})).status,404);
  const person=await readFile(new URL('../../docs/history/prototype-images/campaign.png',import.meta.url));
  const garment=await readFile(new URL('../../mobile/assets/editorial/off-duty.jpg',import.meta.url));
  const form=(name,bytes)=>{const data=new FormData();data.set(name,new Blob([bytes],{type:'image/jpeg'}),name+'.jpg');return data};
  assert.equal((await call(photoPath,{method:'POST',body:form('file',person)})).status,200);
  assert.equal((await call(photoPath,{method:'HEAD'})).status,200);
  const files=[];
  const predictionStarted = Promise.withResolvers();
  const allowPrediction = Promise.withResolvers();
  let rejectUpload = true;
  let statusReads = 0;
  let generations = 0;
  t.mock.method(globalThis,'fetch',async (address,options)=>{
    const url=new URL(address);
    assert.equal(url.origin,'https://api.pruna.ai');
    assert.equal(options.headers.apikey,'test');
    if(url.pathname==='/v1/files'){
      if (rejectUpload) return new Response(null, {status: 403});
      const image=options.body.get('content');assert.ok(image.size>0);
      files.push(image.name);return Response.json({urls:{get:url.origin+'/v1/files/'+image.name}});
    }
    if(url.pathname==='/v1/predictions'){
      generations++;
      assert.equal(options.headers.Model,'p-image-try-on');
      const {input}=JSON.parse(options.body);
      assert.ok(input.person_image.endsWith('/person.jpg'));assert.ok(input.garment_images[0].endsWith('/garment.jpg'));
      predictionStarted.resolve();
      await allowPrediction.promise;
      return Response.json({id:'test-job'});
    }
    if (url.pathname === '/v1/predictions/status/test-job') {
      if (++statusReads === 1) return new Response(null, {status: 401});
      return Response.json({status:'succeeded',generation_url:'/v1/predictions/delivery/test/result.jpg'});
    }
    assert.equal(url.pathname,'/v1/predictions/delivery/test/result.jpg');
    return new Response(garment,{headers:{'Content-Type':'image/jpeg'}});
  });
  const generate = image => call('/api/try-on/me',{method:'POST',body:form('garment',image)});
  const rejected = await generate(garment);
  assert.equal(rejected.status, 503);
  assert.equal((await rejected.json()).code, 'try_on_upload_failed');
  assert.equal(generations, 0);
  rejectUpload = false;
  const starting=generate(garment);
  await Promise.race([predictionStarted.promise, starting.then(() => assert.fail('Prediction did not start.'))]);
  try {
    const duplicate = await generate(garment);
    assert.equal(duplicate.status,409);
    assert.equal((await duplicate.json()).code,'try_on_already_submitted');
  } finally {
    allowPrediction.resolve();
  }
  const start=await starting;
  assert.equal(start.status,200);
  assert.deepEqual(files.sort(),['garment.jpg','person.jpg']);
  const {id}=await start.json(),job='/api/try-on/'+id;
  assert.deepEqual(await (await generate(garment)).json(),{id});
  assert.equal((await generate(person)).status,429);
  assert.equal(generations,1);
  assert.equal((await (await call(job)).json()).status,'succeeded');
  assert.equal(statusReads, 2);
  assert.equal(generations, 1);
  const result=await call(job+'/result');
  assert.equal(result.headers.get('Content-Type'),'image/jpeg');
  assert.equal((await result.arrayBuffer()).byteLength,garment.length);
  assert.equal((await call(job+'/result',{headers:{Cookie:''}})).status,401);
});

test('deletion ends all shopper sessions, removes try-on data and retries private photo cleanup', async () => {
  const subject = 'delete-legacy-shopper';
  const cookie = 'fc_session=delete-shopper';
  const photo = 'photos/' + subject + '.jpg';
  const stylePhoto = 'style-analysis/' + subject + '.jpg';
  await env.DB.prepare('INSERT INTO users(id,apple_sub_hash,photo_key,email) VALUES(?,?,?,?)')
    .bind(subject, 'legacy-apple-subject', photo, 'deletion-fixture@example.test').run();
  for (const key of ['delete-shopper','delete-other-device']) {
    await env.DB.prepare('INSERT INTO sessions VALUES(?,?,?,?)').bind(await digest(key),'google',subject,now()+60).run();
  }
  await env.DB.prepare('INSERT INTO grants VALUES(?,?,?,?,?,?)').bind('delete-grant','apple',subject,'challenge',now()+60,now()+60).run();
  await env.DB.prepare('INSERT INTO predictions VALUES(?,?,?)').bind('delete-job',subject,'provider-job').run();
  await env.DB.prepare(
    'INSERT INTO style_preferences(user_id,preferences_json,updated_at) VALUES(?,?,?)'
  ).bind(subject, JSON.stringify({version:1}), now()).run();
  await env.DB.prepare('INSERT INTO try_on_attempts(id,account_id,fingerprint,started_at) VALUES(?,?,?,?)')
    .bind('delete-job',subject,'private-fingerprint',now()).run();
  await env.PHOTOS.put(photo, 'test photo');
  await env.PHOTOS.put(stylePhoto, 'test style photo');
  const binding = {...env, PHOTOS: {delete: async () => { throw new Error('Fixture storage outage'); }}};
  const remove = (id, headers={Cookie:cookie}) => worker.fetch(new Request('https://fashion.example/api/auth/me', {
    method:'DELETE',headers,body:JSON.stringify({accountId:id}),
  }),binding);
  assert.equal((await remove(subject,{})).status,401);
  assert.equal((await remove(subject,{Cookie:cookie,Origin:'https://unrelated.example'})).status,403);
  assert.equal((await remove('someone-else')).status,409);

  const accepted = await remove(subject);
  assert.equal(accepted.status,202);
  assert.deepEqual(await accepted.json(),{appleRevocation:'manual'});
  assert.match(accepted.headers.get('Set-Cookie'), /^fc_session=;.*Max-Age=0/);
  assert.equal((await route('/api/auth/me',{headers:{Cookie:'fc_session=delete-other-device'}})).status,401);
  assert.equal(await env.DB.prepare('SELECT id FROM users WHERE id=?').bind(subject).first(),null);
  assert.equal(await env.DB.prepare('SELECT id FROM predictions WHERE user_id=?').bind(subject).first(),null);
  assert.equal(await env.DB.prepare('SELECT user_id FROM style_preferences WHERE user_id=?').bind(subject).first(),null);
  assert.equal(await env.DB.prepare('SELECT hash FROM grants WHERE subject=?').bind(subject).first(),null);
  assert.deepEqual(await env.DB.prepare('SELECT account_id,fingerprint FROM try_on_attempts WHERE id=?').bind('delete-job').first(),
    {account_id:null,fingerprint:null});
  assert.ok(await env.PHOTOS.head(photo));
  assert.ok(await env.PHOTOS.head(stylePhoto));
  await env.DB.prepare('UPDATE account_deletions SET retry_at=0 WHERE account_id=?').bind(subject).run();
  await worker.scheduled({},env);
  assert.equal(await env.PHOTOS.head(photo),null);
  assert.equal(await env.PHOTOS.head(stylePhoto),null);
  assert.equal(await env.DB.prepare('SELECT account_id FROM account_deletions WHERE account_id=?').bind(subject).first(),null);
});

test('removing a saved photo keeps the shopper account', async () => {
  const subject = 'photo-privacy-shopper';
  const cookie = 'fc_session=photo-privacy';
  const key = 'photos/' + subject + '.jpg';
  await env.DB.prepare('INSERT INTO users(id,photo_key) VALUES(?,?)').bind(subject,key).run();
  await env.DB.prepare('INSERT INTO sessions VALUES(?,?,?,?)').bind(await digest('photo-privacy'),'google',subject,now()+60).run();
  await env.PHOTOS.put(key,'test photo');
  const remove = id => route('/api/users/me/photo',{method:'DELETE',headers:{Cookie:cookie},body:JSON.stringify({accountId:id})});
  assert.equal((await remove('different-user')).status,409);
  assert.equal((await remove(subject)).status,204);
  assert.equal(await env.PHOTOS.head(key),null);
  assert.equal((await (await route('/api/auth/me',{headers:{Cookie:cookie}})).json()).hasPhoto,false);
});

test('the shared try-on budget allows only one reservation for the last slot', async () => {
  const accounts = ['budget-shopper-one','budget-shopper-two'];
  for (const account of accounts) await env.DB.prepare('INSERT INTO users(id) VALUES(?)').bind(account).run();
  const used = await env.DB.prepare('SELECT COUNT(*) AS count FROM try_on_attempts WHERE counts_toward_limit=1').first();
  const bindings = {...env, TRY_ON_TOTAL_LIMIT:String(used.count + 1)};
  const results = await Promise.all(accounts.map(account =>
    reserveTryOn(bindings, account, 'fixture-photo', new Blob(['fixture garment']))
  ));
  assert.equal(results.filter(result => result.id).length,1);
  assert.equal(results.find(result => result.response)?.response.status,429);
});

test('a shopper can update only their own profile name', async () => {
  await env.DB.prepare('INSERT INTO users(id) VALUES(?)').bind('profile-owner').run();
  await env.DB.prepare('INSERT INTO sessions VALUES(?,?,?,?)').bind(await digest('profile-session'),'google','profile-owner',now()+120).run();
  const headers = {Cookie:'fc_session=profile-session','Content-Type':'application/json'};
  const update = (accountId,firstName) => route('/api/auth/me',{method:'POST',headers,body:JSON.stringify({accountId,firstName})});
  assert.equal((await update('another-shopper','Test')).status,409);
  assert.equal((await update('profile-owner','   ')).status,400);
  assert.equal((await update('profile-owner',' Alex ')).status,200);
  assert.equal((await (await route('/api/auth/me',{headers})).json()).firstName,'Alex');
});

test('full contact details are scoped to the authenticated shopper and omitted from session checks', async () => {
  await env.DB.prepare('INSERT INTO users(id,phone,email) VALUES(?,?,?)')
    .bind('phone-shopper','+12025550123','shopper@example.test').run();
  await env.DB.prepare('INSERT INTO sessions VALUES(?,?,?,?)')
    .bind(await digest('contact-session'),'google','phone-shopper',now()+120).run();
  const headers = {Cookie:'fc_session=contact-session'};
  const summary = await (await route('/api/auth/me',{headers})).json();
  assert.equal(summary.phone,'•••• 123');
  assert.equal(summary.phoneNumber,undefined);
  assert.equal(summary.email,undefined);
  const profile = await route('/api/auth/me?include=contact',{headers});
  assert.equal(profile.headers.get('Cache-Control'),'no-store');
  const shopper = await profile.json();
  assert.equal(shopper.phoneNumber,'+12025550123');
  assert.equal(shopper.email,'shopper@example.test');
  assert.equal((await route('/api/auth/me?include=contact')).status,401);
});

test('Apple form callback verifies the signed identity and reuses the same shopper account', async t => {
  const {generateKeyPair, exportJWK, exportPKCS8, jwtVerify, SignJWT} = await import('jose');
  const signing = await generateKeyPair('ES256', {extractable:true});
  const apple = await generateKeyPair('RS256');
  const jwk = {...await exportJWK(apple.publicKey), kid:'apple-test-key', alg:'RS256'};
  const origin = 'https://fashion.example';
  const appleOrigin = 'https://appleid.apple.com';
  const client = 'com.example.fashion.web';
  const bindings = {...env, AUTH_PUBLIC_ORIGIN:origin, APPLE_SERVICES_ID:client,
    APPLE_TEAM_ID:'fixture-team', APPLE_KEY_ID:'fixture-signing-key', APPLE_PRIVATE_KEY:await exportPKCS8(signing.privateKey),
    APPLE_TOKEN_ENCRYPTION_KEY:'A'.repeat(43)};
  const call = (path, init) => worker.fetch(new Request(origin + path, init), bindings);
  const post = value => ({method:'POST', body:JSON.stringify(value)});
  const startPath = '/api/auth/sign-in/apple/start';
  const callbackPath = '/api/auth/sign-in/apple/callback';
  assert.deepEqual(await (await route('/api/auth/providers')).json(), {apple:false});
  assert.equal((await route(startPath,post({platform:'native'}))).status, 503);
  assert.deepEqual(await (await call('/api/auth/providers')).json(), {apple:true});
  assert.equal((await call(startPath,post({platform:'native',returnTo:'https://other.example'}))).status, 400);

  const refresh = 'fixture-apple-refresh-token';
  let nonce, codeExchanges = 0, revocations = 0;
  t.mock.method(globalThis, 'fetch', async (address, init) => {
    assert.equal(init.redirect, 'manual');
    if (String(address) === appleOrigin + '/auth/keys') return Response.json({keys:[jwk]});
    if (String(address) === appleOrigin + '/auth/revoke') {
      const form = new URLSearchParams(init.body);
      assert.equal(form.get('token'),refresh);
      assert.equal(form.get('client_id'),client);
      assert.equal(form.get('token_type_hint'),'refresh_token');
      revocations++;
      return new Response(null,{status:200});
    }
    assert.equal(String(address), appleOrigin + '/auth/token');
    codeExchanges++;
    const form = new URLSearchParams(init.body);
    assert.equal(form.get('redirect_uri'), origin + callbackPath);
    const {protectedHeader} = await jwtVerify(form.get('client_secret'), signing.publicKey, {
      issuer:bindings.APPLE_TEAM_ID, audience:appleOrigin, subject:client, algorithms:['ES256'],
    });
    assert.equal(protectedHeader.kid, bindings.APPLE_KEY_ID);
    const claims = codeExchanges === 1
      ? {nonce,email:'apple@example.test',email_verified:'true'}
      : {nonce,email:'unverified@example.test',email_verified:'false'};
    const idToken = await new SignJWT(claims)
      .setProtectedHeader({alg:'RS256', kid:jwk.kid}).setIssuer(appleOrigin)
      .setSubject('apple-fixture-subject').setAudience(client).setIssuedAt().setExpirationTime('5m').sign(apple.privateKey);
    return Response.json({id_token:idToken,refresh_token:codeExchanges===1 ? refresh : undefined});
  });

  async function begin(platform) {
    const start = await (await call(startPath, post({platform}))).json();
    const browser = await worker.fetch(new Request(start.url), bindings);
    const url = new URL(browser.headers.get('Location'));
    assert.equal(url.origin, appleOrigin);
    assert.equal(url.searchParams.get('response_mode'), 'form_post');
    assert.equal(url.searchParams.get('scope'), 'name email');
    assert.equal(url.searchParams.get('redirect_uri'), origin + callbackPath);
    const [cookie] = browser.headers.getSetCookie();
    assert.match(cookie, /HttpOnly; SameSite=None/);
    return {verifier:start.verifier, state:url.searchParams.get('state'), nonce:url.searchParams.get('nonce'), cookie:cookie.split(';')[0]};
  }

  const submit = (flow, values={}, sendCookie=true) => call(callbackPath, {
    method:'POST', headers:{Origin:appleOrigin, ...(sendCookie?{Cookie:flow.cookie}:{})},
    body:new URLSearchParams({state:flow.state, ...values}),
  });

  const native = await begin('native');
  assert.equal((await submit(native,{code:'fixture-code'},false)).status, 400);
  assert.equal(codeExchanges, 0);
  nonce = native.nonce;
  const callback = await submit(native, {code:'fixture-code', user:JSON.stringify({name:{firstName:'Taylor'}})});
  const returned = new URL(callback.headers.get('Location'));
  assert.equal(returned.protocol + '//' + returned.host + returned.pathname, 'fashioncentre://auth/complete');
  assert.equal((await submit(native, {code:'fixture-code'})).status, 400);
  const proof = post({grant:returned.searchParams.get('grant'), verifier:native.verifier});
  const finish = await call('/api/auth/sign-in/apple/finish', proof);
  assert.equal(finish.status, 204);
  assert.equal((await call('/api/auth/sign-in/apple/finish', proof)).status, 400);
  const account = cookie => call('/api/auth/me?include=contact', {headers:{Cookie:cookie}});
  const shopper = await (await account(finish.headers.getSetCookie()[0].split(';')[0])).json();
  assert.equal(shopper.firstName, 'Taylor');
  assert.equal(shopper.email, 'apple@example.test');
  await env.DB.prepare('UPDATE users SET photo_key=? WHERE id=?').bind('legacy-photo', shopper.id).run();

  const web = await begin('web');
  nonce = web.nonce;
  const returning = await submit(web, {code:'returning-fixture-code'});
  const cookie = returning.headers.getSetCookie()[1].split(';')[0];
  const existing = await (await account(cookie)).json();
  assert.equal(existing.id, shopper.id);
  assert.equal(existing.hasPhoto, true);
  assert.equal(existing.email, 'apple@example.test');
  assert.equal((await call('/api/auth/logout', {method:'POST', headers:{Cookie:cookie}})).status, 204);
  assert.equal((await account(cookie)).status, 401);

  const invalid = await begin('web');
  nonce = 'wrong-nonce';
  const rejected = await submit(invalid, {code:'invalid-nonce'});
  assert.match(rejected.headers.get('Location'), /signin=failed/);
  assert.equal(rejected.headers.getSetCookie().length, 1);

  const cancel = await begin('native');
  const cancelled = await submit(cancel, {error:'user_cancelled_authorize'});
  assert.equal(cancelled.headers.get('Location'), 'fashioncentre://auth/complete?signin=cancelled');
  assert.equal(codeExchanges, 3);

  // Only the Apple callback accepts a cross-origin POST.
  assert.equal((await call('/api/auth/logout', {method:'POST', headers:{Origin:appleOrigin}})).status, 403);
  const saved = await env.DB.prepare('SELECT apple_refresh_token FROM users WHERE id=?').bind(shopper.id).first();
  assert.ok(saved.apple_refresh_token);
  assert.ok(!saved.apple_refresh_token.includes(refresh));
  const deleted = await call('/api/auth/me', {
    method:'DELETE',headers:{Cookie:finish.headers.getSetCookie()[0].split(';')[0]},
    body:JSON.stringify({accountId:shopper.id}),
  });
  assert.equal(deleted.status,202);
  assert.deepEqual(await deleted.json(),{appleRevocation:'scheduled'});
  assert.equal(revocations,1);
});

test('WhatsApp responses keep the code private and a failed delivery expires its challenge', async t => {
  const bindings = {...env, OTP_SECRET:'test-only-digest-secret', WHATSAPP_TOKEN:'test-only-token',
    WHATSAPP_PHONE_ID:'test-phone-id', WHATSAPP_TEMPLATE:'test-template'};
  const request = (action, value) => worker.fetch(new Request('https://fashion.example/api/auth/' + action, {
    method:'POST', body:JSON.stringify(value),
  }), bindings);
  const codes = new Map();
  const phone = '+12025550198';
  const failedPhone = '+12025550196';

  t.mock.method(globalThis, 'fetch', async (address, options) => {
    assert.match(String(address), /^https:\/\/graph\.facebook\.com\/v\d+\.\d+\/test-phone-id\/messages$/);
    assert.equal(options.redirect, 'manual');
    const payload = JSON.parse(options.body);
    const value = payload.template.components[0].parameters[0].text;
    assert.match(value, /^\d{6}$/);
    codes.set('+' + payload.to, value);
    if ('+' + payload.to === failedPhone) throw new TypeError('Mock delivery timeout.');
    return Response.json({messages:[{id:'test-delivery'}]});
  });
  const start = await request('request-code', {phone});
  assert.equal(start.status, 200);
  assert.deepEqual(await start.json(), {expiresInSeconds:120, resendInSeconds:30});
  assert.equal((await request('request-code', {phone})).status, 429);
  const verify = () => request('verify-code', {phone, code:codes.get(phone)});
  const authorized = await verify();
  assert.equal(authorized.status, 200);
  assert.match(authorized.headers.get('Set-Cookie'), /^fc_session=.*; Secure; HttpOnly;/);
  assert.equal((await verify()).status, 410);

  assert.equal((await request('request-code', {phone:failedPhone})).status, 503);
  assert.equal((await request('verify-code', {phone:failedPhone, code:codes.get(failedPhone)})).status, 410);
  assert.equal((await request('request-code', {phone:failedPhone})).status, 429);
});
