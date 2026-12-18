import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {getPlatformProxy} from 'wrangler';
import worker from '../src/index.js';
import {digest,now} from '../src/http.js';

let platform,env;

before(async()=>{
  platform=await getPlatformProxy({persist:false});
  env=platform.env;
  const migrations=new URL('../migrations/',import.meta.url);
  for(const file of (await readdir(migrations)).filter(name=>name.endsWith('.sql')).sort()){
    const schema=await readFile(new URL(file,migrations),'utf8');
    for(const sql of schema.split(';').filter(s=>s.trim())) await env.DB.prepare(sql).run();
  }
});

after(async()=>{await platform?.dispose();});

function request(path,init={}){
  return worker.fetch(new Request('https://fashion.example'+path,init),env);
}

async function createAccount(id,sessionKey){
  await env.DB.prepare('INSERT INTO users(id) VALUES(?)').bind(id).run();
  await env.DB.prepare('INSERT INTO sessions VALUES(?,?,?,?)')
    .bind(await digest(sessionKey),'google',id,now()+3600).run();
  return 'fc_session='+sessionKey;
}

const endpoint='/api/users/me/style-preferences';

function samplePreferences(){
  return {
    version:1,
    gender:'Female',
    ageGroup:'25–34',
    occasions:['Everyday','Office / Work'],
    styles:['Casual','Minimal / Simple'],
    categories:['Tops','Dresses'],
    colours:['Black','Blue'],
    fitPreferences:['Regular fit'],
    priorities:['Comfort','Fabric quality'],
    budget:'Mid-range',
    buyingStyle:'Single pieces',
    comfortVsLooks:3,
    salePreference:'Both'
  };
}

test('style preferences require an authenticated account for GET and PUT',async()=>{
  assert.equal((await request(endpoint)).status,401);
  assert.equal((await request(endpoint,{
    method:'PUT',
    headers:{'Content-Type':'application/json'},
    body:JSON.stringify({preferences:samplePreferences()})
  })).status,401);
});

test('a customer can save and retrieve their style preferences',async()=>{
  const cookie=await createAccount('style-customer-one','style-session-one');

  const initial=await request(endpoint,{headers:{Cookie:cookie}});
  assert.equal(initial.status,200);
  assert.deepEqual(await initial.json(),{preferences:null,updatedAt:null});

  const preferences=samplePreferences();
  const saved=await request(endpoint,{
    method:'PUT',
    headers:{Cookie:cookie,'Content-Type':'application/json'},
    body:JSON.stringify({preferences})
  });

  assert.equal(saved.status,200);
  const savedBody=await saved.json();
  assert.equal(savedBody.ok,true);
  assert.deepEqual(savedBody.preferences,preferences);
  assert.equal(typeof savedBody.updatedAt,'number');

  const retrieved=await request(endpoint,{headers:{Cookie:cookie}});
  assert.equal(retrieved.status,200);
  assert.deepEqual(await retrieved.json(),{
    preferences,
    updatedAt:savedBody.updatedAt
  });
});

test('style preferences remain private to each customer and can be updated',async()=>{
  const cookieA=await createAccount('style-customer-two','style-session-two');
  const cookieB=await createAccount('style-customer-three','style-session-three');

  const first=samplePreferences();
  await request(endpoint,{
    method:'PUT',
    headers:{Cookie:cookieA,'Content-Type':'application/json'},
    body:JSON.stringify({preferences:first})
  });

  const otherAccount=await request(endpoint,{headers:{Cookie:cookieB}});
  assert.deepEqual(await otherAccount.json(),{preferences:null,updatedAt:null});

  const updated={
    ...first,
    styles:['Elegant / Classy'],
    colours:['Green'],
    budget:'Premium'
  };

  const updateResponse=await request(endpoint,{
    method:'PUT',
    headers:{Cookie:cookieA,'Content-Type':'application/json'},
    body:JSON.stringify({preferences:updated})
  });
  assert.equal(updateResponse.status,200);

  const retrieved=await request(endpoint,{headers:{Cookie:cookieA}});
  assert.deepEqual((await retrieved.json()).preferences,updated);

  const stillPrivate=await request(endpoint,{headers:{Cookie:cookieB}});
  assert.deepEqual(await stillPrivate.json(),{preferences:null,updatedAt:null});
});

test('invalid preferences are rejected without overwriting saved preferences',async()=>{
  const cookie=await createAccount('style-customer-four','style-session-four');
  const original=samplePreferences();

  await request(endpoint,{
    method:'PUT',
    headers:{Cookie:cookie,'Content-Type':'application/json'},
    body:JSON.stringify({preferences:original})
  });

  const invalidCases=[
    {...original,gender:'Unknown'},
    {...original,colours:['Black','Black']},
    {...original,comfortVsLooks:6},
    {...original,styles:['Not a supported style']}
  ];

  for(const preferences of invalidCases){
    const response=await request(endpoint,{
      method:'PUT',
      headers:{Cookie:cookie,'Content-Type':'application/json'},
      body:JSON.stringify({preferences})
    });
    assert.equal(response.status,400);
  }

  const retrieved=await request(endpoint,{headers:{Cookie:cookie}});
  assert.deepEqual((await retrieved.json()).preferences,original);
});

test('unsupported methods are rejected for authenticated customers',async()=>{
  const cookie=await createAccount('style-customer-five','style-session-five');
  const response=await request(endpoint,{
    method:'POST',
    headers:{Cookie:cookie}
  });
  assert.equal(response.status,405);
});