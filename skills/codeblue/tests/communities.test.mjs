import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectCommunities } from '../scripts/lib/communities.mjs';

const file = (repo, p) => ({ id: `file:${repo}/${p}`, kind: 'file', label: p.split('/').pop(), facts: {} });
const imp = (a, b) => ({ from: a, to: b, kind: 'import' });

function twoClusters() {
  const A = ['a1', 'a2', 'a3', 'a4'].map(n => file('r', `billing/${n}.js`)), B = ['b1', 'b2', 'b3', 'b4'].map(n => file('r', `search/${n}.js`));
  const edges = [];
  for (const g of [A, B]) for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length; j++) edges.push(imp(g[i].id, g[j].id));
  edges.push(imp(A[0].id, B[0].id)); // the single bridge
  return { nodes: [...A, ...B], edges, A, B };
}

test('two tightly linked groups become two communities, named after their folder', () => {
  const bp = twoClusters();
  assert.equal(detectCommunities(bp), 2);
  assert.deepEqual(bp.communities.map(c => c.size), [4, 4]);
  assert.ok(bp.communities.some(c => /billing/.test(c.name)) && bp.communities.some(c => /search/.test(c.name)));
  assert.equal(bp.A[1].community, bp.A[2].community);
  assert.notEqual(bp.A[1].community, bp.B[1].community);
});

test('the lone bridge is reported as a surprising connection; the hub is a core abstraction', () => {
  const bp = twoClusters(); detectCommunities(bp);
  assert.equal(bp.surprising.length, 1);
  assert.match(bp.surprising[0].why, /almost unconnected/);
  assert.ok(bp.godNodes.length > 0 && bp.godNodes[0].degree >= 3);
});

test('the result is deterministic and test files are never core abstractions', () => {
  const a = twoClusters(), b = twoClusters(); b.nodes[1].facts.testStatus = 'test';
  detectCommunities(a); detectCommunities(b);
  const again = twoClusters(); detectCommunities(again);
  assert.deepEqual(a.communities, again.communities);
  assert.ok(!b.godNodes.some(g => g.id === b.nodes[1].id));
});

test('tiny graphs give no communities instead of noise', () => {
  const bp = { nodes: [file('r', 'x.js'), file('r', 'y.js')], edges: [imp('file:r/x.js', 'file:r/y.js')] };
  assert.equal(detectCommunities(bp), 0);
});
