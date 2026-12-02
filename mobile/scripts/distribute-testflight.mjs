import { createPrivateKey, sign } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';

const groupId = 'c2d2e384-0af9-4194-913b-f0f9c86eef93';
const groupName = 'Initial iOS Testing';
const testNotes = 'Test the latest iOS build of Fashion Centre. Please report any issues through TestFlight.';
const submittedStates = new Set(['WAITING_FOR_BETA_REVIEW', 'IN_BETA_REVIEW', 'IN_BETA_TESTING']);
const { ASC_TESTFLIGHT_CREDENTIALS, APP_VERSION, BUILD_NUMBER } = process.env;

if (!ASC_TESTFLIGHT_CREDENTIALS || !APP_VERSION || !BUILD_NUMBER) {
  throw new Error('TestFlight delivery requires ASC_TESTFLIGHT_CREDENTIALS, APP_VERSION, and BUILD_NUMBER.');
}

const { issuerId, keyId, privateKey } = JSON.parse(await readFile(ASC_TESTFLIGHT_CREDENTIALS, 'utf8'));
const key = createPrivateKey(privateKey);
const { submit } = JSON.parse(await readFile(new URL('../eas.json', import.meta.url), 'utf8'));
const appId = submit.testflight.ios.ascAppId;
const baseUrl = 'https://api.appstoreconnect.apple.com/v1/';
const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');

async function apple(path, method = 'GET', body) {
  const issuedAt = Math.floor(Date.now() / 1000);
  const header = encode({ alg: 'ES256', kid: keyId, typ: 'JWT' });
  const claims = encode({ iss: issuerId, iat: issuedAt, exp: issuedAt + 300, aud: 'appstoreconnect-v1' });
  const unsigned = `${header}.${claims}`;
  const signature = sign('sha256', Buffer.from(unsigned), { key, dsaEncoding: 'ieee-p1363' });
  const response = await fetch(new URL(path, baseUrl), {
    method,
    headers: {
      Authorization: `Bearer ${unsigned}.${signature.toString('base64url')}`,
      'Content-Type': 'application/json',
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) {
    const { errors } = await response.json().catch(() => ({}));
    const code = errors?.[0]?.code ?? 'UNKNOWN';
    const error = new Error(`App Store Connect ${method} ${path.split('?')[0]} returned ${response.status} (${code}).`);
    error.code = code;
    throw error;
  }
  return response.status === 204 ? undefined : (await response.json()).data;
}

async function waitForProcessedBuild() {
  const filters = new URLSearchParams({
    'filter[app]': appId,
    'filter[version]': BUILD_NUMBER,
    'filter[preReleaseVersion.version]': APP_VERSION,
    'filter[preReleaseVersion.platform]': 'IOS',
    limit: '2',
  });
  const deadline = Date.now() + 20 * 60_000;
  while (Date.now() < deadline) {
    const builds = await apple(`builds?${filters}`);
    if (builds.length > 1) throw new Error('More than one App Store Connect build matched the release.');
    const build = builds[0];
    if (build?.attributes.processingState === 'VALID') return build;
    if (build && build.attributes.processingState !== 'PROCESSING') {
      throw new Error(`App Store Connect build processing ended with ${build.attributes.processingState}.`);
    }
    await delay(20_000);
  }
  throw new Error(`App Store Connect is still processing ${APP_VERSION} (${BUILD_NUMBER}).`);
}

const group = await apple(`betaGroups/${groupId}?include=app`);
if (group.attributes.name !== groupName || group.attributes.isInternalGroup
    || group.attributes.publicLinkEnabled || group.relationships.app.data.id !== appId) {
  throw new Error('The configured TestFlight group is no longer the private Fashion Centre testing group.');
}

const build = await waitForProcessedBuild();
const buildPath = `builds/${build.id}`;
const buildLink = { type: 'builds', id: build.id };
const beta = await apple(`${buildPath}/buildBetaDetail`);
if (!beta.attributes.autoNotifyEnabled) {
  await apple(`buildBetaDetails/${beta.id}`, 'PATCH', {
    data: { type: 'buildBetaDetails', id: beta.id, attributes: { autoNotifyEnabled: true } },
  });
}

const notes = await apple(`${buildPath}/betaBuildLocalizations`);
if (!notes.some((note) => note.attributes.locale === 'en-US')) {
  await apple('betaBuildLocalizations', 'POST', {
    data: {
      type: 'betaBuildLocalizations',
      attributes: { locale: 'en-US', whatsNew: testNotes },
      relationships: { build: { data: buildLink } },
    },
  });
}

const { relationships } = await apple(`${buildPath}?include=betaGroups`);
const groups = relationships.betaGroups?.data ?? [];
if (!groups.some((entry) => entry.id === groupId)) {
  await apple(`betaGroups/${groupId}/relationships/builds`, 'POST', { data: [buildLink] });
}

const { externalBuildState } = (await apple(`${buildPath}/buildBetaDetail`)).attributes;
if (externalBuildState === 'READY_FOR_BETA_SUBMISSION') {
  try {
    await apple('betaAppReviewSubmissions', 'POST', {
      data: { type: 'betaAppReviewSubmissions', relationships: { build: { data: buildLink } } },
    });
  } catch (error) {
    if (error.code !== 'ENTITY_UNPROCESSABLE.ANOTHER_BUILD_IN_REVIEW') throw error;
    throw new Error(`${APP_VERSION} (${BUILD_NUMBER}) is assigned to ${groupName}. Retry delivery after Apple finishes reviewing the earlier ${APP_VERSION} build.`, { cause: error });
  }
  console.log(`Submitted ${APP_VERSION} (${BUILD_NUMBER}) to Apple Beta App Review for ${groupName}.`);
} else if (externalBuildState === 'BETA_APPROVED') {
  await apple('buildBetaNotifications', 'POST', {
    data: { type: 'buildBetaNotifications', relationships: { build: { data: buildLink } } },
  });
  console.log(`Notified ${groupName} about ${APP_VERSION} (${BUILD_NUMBER}).`);
} else if (submittedStates.has(externalBuildState)) {
  console.log(`${APP_VERSION} (${BUILD_NUMBER}) is assigned to ${groupName}. Apple status ${externalBuildState}.`);
} else {
  throw new Error(`Apple cannot deliver ${APP_VERSION} (${BUILD_NUMBER}) while it is ${externalBuildState}.`);
}
