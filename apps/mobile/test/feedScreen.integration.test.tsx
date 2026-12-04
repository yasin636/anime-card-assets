// Integration tests: real FeedScreen + real EconomyProvider + captured fetch
// transport. Verifies the Feed read path dispatches through EconomyProvider even
// while a pending mutation exists, publish safety with an unresolved attachment,
// and error/Retry/draft wiring at runtime (not pure mappings).
// Run: node --import ./test/register.mjs --test test/feedScreen.integration.test.tsx
import {test, beforeEach} from 'node:test';
import assert from 'node:assert/strict';
import React, {act} from 'react';
import TestRenderer from 'react-test-renderer';
import {EconomyProvider, useEconomy} from '../src/collection/EconomyProvider';
import {FeedScreen} from '../src/social/FeedScreen';
import {__store} from './stubs/async-storage';
import {setUploaderState} from './stubs/photo-uploader';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

type Call = {url: string; method: string; body: any};
const calls: Call[] = [];
let handler: (c: Call) => {ok: boolean; status: number; json: () => Promise<any>};

(globalThis as any).fetch = async (url: any, opts: any) => {
  const method = opts?.method || 'GET';
  const body = opts?.body ? JSON.parse(opts.body) : null;
  const call = {url: String(url), method, body};
  calls.push(call);
  return handler(call);
};

const post: any = {
  id: 'p1',
  uid: 'u1',
  username: 'anime_fan',
  avatar: '',
  gems: 0,
  equippedTheme: '',
  caption: 'Hello',
  linkUrl: '',
  mediaUrl: '',
  mediaType: '',
  hasLegacyMedia: false,
  created_at_ms: Date.now(),
  isAdmin: false,
  edited: false,
  version: 1,
  likesCount: 0,
  liked: false,
  shareCount: 0,
  reaction: '',
  reactions: {},
  comments: [],
};

const today = new Date().toISOString().slice(0, 10);

function defaultHandler(c: Call) {
  if (c.url.endsWith('/v1/economy/status')) {
    return {ok: true, status: 200, json: async () => ({profileReadable: true, mutationsAllowed: true})};
  }
  if (c.method === 'POST') {
    const t = c.body?.command?.type;
    if (t === 'feedView') {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          result: {
            type: 'feedView',
            posts: [post],
            socialCapability: 'social-v1',
            missionData: {date: today, progress: {}, claimed: {}},
            dailyPosts: 0,
            admin: false,
            serverNow: Date.now(),
          },
        }),
      };
    }
    if (t === 'feedCreate') {
      return {
        ok: true,
        status: 200,
        json: async () => ({result: {type: 'feedCreate', post: {...post, id: 'p2', caption: c.body.command.caption}}}),
      };
    }
    if (t === 'summon') {
      return {ok: true, status: 200, json: async () => ({result: {type: 'summon'}})};
    }
  }
  return {ok: false, status: 404, json: async () => ({error: 'not-found'})};
}

async function flush(n = 10) {
  for (let i = 0; i < n; i++) {
    await act(async () => {
      await Promise.resolve();
      await new Promise((r) => setTimeout(r, 0));
    });
  }
}

function Probe({onEco}: {onEco: (e: any) => void}) {
  const e = useEconomy();
  onEco(e);
  return null;
}

let eco: any = null;
let tree: any = null;

async function mountFeed() {
  await act(async () => {
    tree = TestRenderer.create(
      React.createElement(
        EconomyProvider,
        null,
        React.createElement(Probe, {onEco: (e: any) => (eco = e)}),
        React.createElement(FeedScreen),
      ),
    );
  });
  await flush();
}

function press(label: string) {
  const nodes = tree.root.findAllByProps({accessibilityLabel: label});
  assert.ok(nodes.length > 0, `pressable not found: ${label}`);
  return nodes[0].props;
}

function findProps(label: string) {
  const nodes = tree.root.findAllByProps({accessibilityLabel: label});
  assert.ok(nodes.length > 0, `element not found: ${label}`);
  return nodes[0].props;
}

beforeEach(() => {
  __store.clear();
  calls.length = 0;
  handler = defaultHandler;
  setUploaderState(false, null);
  eco = null;
  if (tree) {
    tree.unmount();
    tree = null;
  }
});

test('integration: feed read dispatches while a pending mutation exists, without overwriting or clearing it', async () => {
  // A stuck pending mutation (summon) is persisted before the screen mounts.
  __store.set(
    'economy.pending.v1.test-uid',
    JSON.stringify({operationId: 'op-pending-1', command: {type: 'summon'}}),
  );
  await mountFeed();

  const feedCall = calls.find((c) => c.method === 'POST' && c.body?.command?.type === 'feedView');
  assert.ok(feedCall, 'feedView request must be dispatched despite the pending mutation');

  // The read used its own operation id and never touched the pending mutation.
  assert.notEqual(feedCall!.body.operationId, 'op-pending-1');
  const stored = __store.get('economy.pending.v1.test-uid');
  assert.ok(stored, 'pending mutation must remain persisted');
  assert.equal(JSON.parse(stored!).operationId, 'op-pending-1');
  assert.equal(eco.pending?.operationId, 'op-pending-1', 'pending mutation state must survive the read');
  assert.equal(eco.feedCache?.posts?.length, 1, 'feed result must be applied');
});

test('integration: reads/navigation work while pending mutation; mutations stay locked', async () => {
  __store.set(
    'economy.pending.v1.test-uid',
    JSON.stringify({operationId: 'op-pending-2', command: {type: 'summon'}}),
  );
  await mountFeed();

  // Read control (Refresh feed) is enabled; mutation control (Like) is locked.
  assert.equal(press('Refresh feed').disabled, false, 'read control must work during pending mutation');
  const like = findProps('Like post');
  assert.equal(like.disabled, true, 'mutation control must stay locked during pending mutation');
});

test('integration: unresolved attachment blocks publish; draft persists; publish works after resolve with mediaId', async () => {
  await mountFeed();

  // Open the composer and simulate a stuck (pending, not ready) upload.
  await act(async () => {
    press('Create a post').onPress();
  });
  await act(async () => {
    setUploaderState(true, null);
  });
  await flush();

  await act(async () => {
    findProps('Post caption').onChangeText('draft caption');
  });
  await flush();

  // Draft is persisted locally.
  assert.ok(__store.get('feed.draft.v1.test-uid'), 'draft must be saved on this phone');

  // Publish is blocked: no feedCreate request may leave the phone.
  const publish = press('Publish moment');
  assert.equal(publish.disabled, true, 'publish must be blocked with an unresolved attachment');
  await act(async () => {
    publish.onPress();
  });
  await flush();
  assert.ok(
    !calls.some((c) => c.method === 'POST' && c.body?.command?.type === 'feedCreate'),
    'no feedCreate may be sent with an unresolved attachment',
  );
  // Draft survives the blocked publish.
  assert.ok(__store.get('feed.draft.v1.test-uid'), 'draft must survive a blocked publish');

  // Resolve the upload explicitly, then publish carries the mediaId.
  await act(async () => {
    setUploaderState(false, 'media-1');
  });
  await flush();
  const publish2 = press('Publish moment');
  assert.equal(publish2.disabled, false, 'publish must be allowed once the attachment is resolved');
  await act(async () => {
    publish2.onPress();
  });
  await flush();
  const createCall = calls.find((c) => c.method === 'POST' && c.body?.command?.type === 'feedCreate');
  assert.ok(createCall, 'feedCreate must be dispatched after resolve');
  assert.equal(createCall!.body.command.mediaId, 'media-1', 'resolved mediaId must be attached to the post');
});

test('integration: feed error ends loading, Retry works, draft persists, controls return', async () => {
  __store.set('feed.draft.v1.test-uid', JSON.stringify({caption: 'saved draft', link: ''}));
  // First feed request fails; subsequent (Retry) succeeds.
  let fail = true;
  handler = (c: Call) => {
    if (c.url.endsWith('/v1/economy/status')) {
      return {ok: true, status: 200, json: async () => ({profileReadable: true, mutationsAllowed: true})};
    }
    if (c.method === 'POST' && c.body?.command?.type === 'feedView') {
      if (fail) {
        return {ok: false, status: 500, json: async () => ({error: 'service-unavailable'})};
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          result: {
            type: 'feedView',
            posts: [post],
            socialCapability: 'social-v1',
            missionData: {date: today, progress: {}, claimed: {}},
            dailyPosts: 0,
            admin: false,
            serverNow: Date.now(),
          },
        }),
      };
    }
    return defaultHandler(c);
  };

  await mountFeed();

  // Open the composer so the draft TextInput is rendered.
  await act(async () => {
    press('Create a post').onPress();
  });
  await flush();

  // Loading ended: error state with a working Retry, no infinite spinner.
  const retry = press('Retry feed');
  assert.ok(retry, 'retry control must be rendered');
  assert.ok(
    !tree.root.findAll((n: any) => (n.props?.children && typeof n.props.children === 'string' && n.props.children.includes('আসছে'))).length,
    'loading must end on error — no infinite spinner',
  );

  // Draft restored from storage and still present after the failure.
  assert.equal(findProps('Post caption').value, 'saved draft');
  assert.ok(__store.get('feed.draft.v1.test-uid'), 'draft must persist across the error');

  // Retry re-dispatches and the feed loads.
  fail = false;
  await act(async () => {
    retry.onPress();
  });
  await flush();
  const retryCall = calls.filter((c) => c.method === 'POST' && c.body?.command?.type === 'feedView');
  assert.equal(retryCall.length, 2, 'Retry must dispatch a second feed request');
  assert.equal(eco.feedCache?.posts?.length, 1, 'feed must load after Retry');

  // Controls return: read and mutation controls are enabled again.
  assert.equal(press('Refresh feed').disabled, false);
  assert.equal(findProps('Like post').disabled, false, 'mutation controls must return after the error resolves');
});

test('integration: retrying a pending mutation reuses the same operationId', async () => {
  __store.set(
    'economy.pending.v1.test-uid',
    JSON.stringify({operationId: 'op-identity-1', command: {type: 'summon'}}),
  );
  await mountFeed();

  // Retry the pending operation (no new command) — the persisted operationId is reused.
  await act(async () => {
    await eco.run();
  });
  await flush();
  const summonCall = calls.find((c) => c.method === 'POST' && c.body?.command?.type === 'summon');
  assert.ok(summonCall, 'pending retry must dispatch the mutation');
  assert.equal(summonCall!.body.operationId, 'op-identity-1', 'retry must reuse the same operation identity');
});
