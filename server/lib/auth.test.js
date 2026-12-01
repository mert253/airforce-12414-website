import test from 'node:test';
import assert from 'node:assert/strict';
import { requireMember, bearerToken } from './auth.js';
import { HttpError } from './http.js';

// A minimal stand-in for the Supabase admin client: auth.getUser plus
// from(table).select().eq().maybeSingle() resolving to the configured rows.
function fakeClients({ user = { id: 'u1', email: 'uye@example.test' }, member, season = 2027, userError = null } = {}) {
  const calls = { getUser: [], tables: [], user: [] };
  const rows = {
    members: member === undefined
      ? {
          id: 'u1', email: 'uye@example.test', display_name: 'Deneme Üye', status: 'active', season: 2027,
          member_grants: [{ grant: 'author' }],
          subteam_members: [{ subteam: 'yazilim', is_lead: true }],
        }
      : member,
    settings: { value: season },
  };
  const admin = {
    auth: {
      async getUser(jwt) {
        calls.getUser.push(jwt);
        if (userError) return { data: { user: null }, error: userError };
        return { data: { user }, error: null };
      },
    },
    from(table) {
      calls.tables.push(table);
      const chain = {
        select: () => chain,
        eq: () => chain,
        maybeSingle: async () => ({ data: rows[table] ?? null, error: null }),
        single: async () => ({ data: rows[table] ?? null, error: null }),
      };
      return chain;
    },
  };
  const userDb = { kind: 'user-db' };
  return { calls, clients: { admin, user: (jwt) => { calls.user.push(jwt); return userDb; } }, userDb };
}

const request = (authorization) =>
  new Request('http://127.0.0.1:5173/api/panel/x', { headers: authorization ? { authorization } : {} });

async function rejects(promise, status, code) {
  await assert.rejects(promise, (error) => {
    assert.ok(error instanceof HttpError, `expected HttpError, got ${error}`);
    assert.equal(error.status, status);
    assert.equal(error.code, code);
    return true;
  });
}

test('bearerToken reads the Bearer scheme case-insensitively', () => {
  assert.equal(bearerToken(request('Bearer abc.def')), 'abc.def');
  assert.equal(bearerToken(request('bearer abc')), 'abc');
  assert.equal(bearerToken(request('Basic abc')), null);
  assert.equal(bearerToken(request('Bearer ')), null);
  assert.equal(bearerToken(request()), null);
});

test('requireMember: missing header → 401 not_signed_in', async () => {
  const { clients, calls } = fakeClients();
  await rejects(requireMember(request(), {}, { clients }), 401, 'not_signed_in');
  assert.equal(calls.getUser.length, 0);
});

test('requireMember: invalid token → 401 not_signed_in', async () => {
  const { clients } = fakeClients({ userError: { message: 'invalid JWT' } });
  await rejects(requireMember(request('Bearer nope'), {}, { clients }), 401, 'not_signed_in');
});

test('requireMember: no member row → 403 membership_inactive', async () => {
  const { clients } = fakeClients({ member: null });
  await rejects(requireMember(request('Bearer t'), {}, { clients }), 403, 'membership_inactive');
});

test('requireMember: inactive member → 403 membership_inactive', async () => {
  const { clients } = fakeClients({
    member: { id: 'u1', email: 'uye@example.test', display_name: 'Ü', status: 'inactive', season: 2027, member_grants: [], subteam_members: [] },
  });
  await rejects(requireMember(request('Bearer t'), {}, { clients }), 403, 'membership_inactive');
});

test('requireMember: member of another season → 403 membership_inactive', async () => {
  const { clients } = fakeClients({ season: 2028 });
  await rejects(requireMember(request('Bearer t'), {}, { clients }), 403, 'membership_inactive');
});

test('requireMember: missing grant → 403 forbidden', async () => {
  const { clients } = fakeClients();
  await rejects(requireMember(request('Bearer t'), {}, { grant: 'admin', clients }), 403, 'forbidden');
});

test('requireMember: active member gets id, grants, subteams and a user-scoped db', async () => {
  const { clients, calls, userDb } = fakeClients();
  const member = await requireMember(request('Bearer jwt-1'), {}, { grant: 'author', clients });
  assert.equal(member.userId, 'u1');
  assert.equal(member.email, 'uye@example.test');
  assert.equal(member.displayName, 'Deneme Üye');
  assert.ok(member.grants instanceof Set);
  assert.deepEqual([...member.grants], ['author']);
  assert.deepEqual(member.subteams, [{ slug: 'yazilim', isLead: true }]);
  assert.equal(member.db, userDb);
  assert.deepEqual(calls.getUser, ['jwt-1']);
  assert.deepEqual(calls.user, ['jwt-1']);
});
