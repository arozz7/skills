// State machine inference: enums used as states, transitions from assignments, match arms and tables.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { extractEnums, findTransitions } from '../scripts/lib/statemachine.mjs';
import { cb, tmpdir, gitRepo, readBp } from './helpers.mjs';

const RUST = `
pub enum JobState { Queued, Running { pid: u32 }, Done, Failed(String) }
impl Job {
    fn start(&mut self) {
        match self.state {
            JobState::Queued => { self.state = JobState::Running { pid: 1 }; }
            _ => {}
        }
    }
    fn finish(&mut self, ok: bool) {
        if let JobState::Running { .. } = self.state {
            self.state = if ok { JobState::Done } else { JobState::Failed("x".into()) };
        }
    }
    fn next(s: JobState) -> JobState {
        match s {
            JobState::Done => JobState::Queued,
            other => other,
        }
    }
}`;

test('rust enum variants are extracted (unit, struct and tuple variants)', () => {
  const [en] = extractEnums(RUST, 'src/job.rs');
  assert.equal(en.name, 'JobState');
  assert.deepEqual(en.variants, ['Queued', 'Running', 'Done', 'Failed']);
});

test('rust transitions come from assignments with a guard and from match arms', () => {
  const [en] = extractEnums(RUST, 'src/job.rs');
  const t = findTransitions(RUST, en).map(x => `${x.from}>${x.to}`);
  assert.ok(t.includes('Queued>Running'), t.join());
  assert.ok(t.includes('Running>Done'), t.join());
  assert.ok(t.includes('Done>Queued'), 'match arm A => B: ' + t.join());
});

test('python enum and a transition table', () => {
  const src = `import enum\nclass Order(enum.Enum):\n    NEW = 1\n    PAID = 2\n    SHIPPED = 3\n\nNEXT = {\n    Order.NEW: [Order.PAID],\n    Order.PAID: [Order.SHIPPED],\n}\n`;
  const [en] = extractEnums(src, 'o.py');
  assert.deepEqual(en.variants, ['NEW', 'PAID', 'SHIPPED']);
  const t = findTransitions(src, en).map(x => `${x.from}>${x.to}`);
  assert.deepEqual(t.sort(), ['NEW>PAID', 'PAID>SHIPPED']);
});

test('typescript enum, assignment and setter call', () => {
  const src = `export enum Phase { Idle, Loading, Ready }\nfunction load(s) {\n  if (s.phase === Phase.Idle) {\n    s.phase = Phase.Loading;\n  }\n}\nfunction done(s) { setStatus(Phase.Ready); }\n`;
  const [en] = extractEnums(src, 'p.ts');
  const t = findTransitions(src, en).map(x => `${x.from}>${x.to}`);
  assert.ok(t.includes('Idle>Loading') && t.includes('*>Ready'), t.join());
});

test('scan adds fsm and state nodes with transition edges, and a rebuild does not duplicate them', () => {
  const t = tmpdir(), out = path.join(t, 'o');
  const r = gitRepo(path.join(t, 'app'), { 'src/job.rs': RUST }, 2);
  cb(t, 'scan', r, '--out', out);
  let bp = readBp(out);
  const fsm = bp.nodes.filter(n => n.kind === 'fsm'), states = bp.nodes.filter(n => n.kind === 'state');
  assert.equal(fsm.length, 1); assert.equal(states.length, 4);
  assert.ok(bp.edges.some(e => e.kind === 'transition'));
  assert.ok(states.find(s => s.label === 'Queued').initial && states.find(s => s.label === 'Failed').terminal);
  cb(t, 'build', '--out', out); bp = readBp(out);
  assert.equal(bp.nodes.filter(n => n.kind === 'state').length, 4, 'rebuild keeps one copy');
});

test('a machine authored in overlay.json becomes states and labelled transitions', async () => {
  const fs = await import('node:fs');
  const t = tmpdir(), out = path.join(t, 'o');
  const r = gitRepo(path.join(t, 'app'), { 'src/a.js': 'export const a = 1;\n' }, 2);
  cb(t, 'scan', r, '--out', out);
  const ovPath = path.join(out, '.codeblue', 'overlay.json');
  const ov = fs.existsSync(ovPath) ? JSON.parse(fs.readFileSync(ovPath, 'utf8')) : { summaries: {}, diagrams: [], stories: [], links: [] };
  ov.stateMachines = [{ id: 'order', name: 'Order', states: ['Placed', 'Paid', 'Shipped'], initial: 'Placed', terminal: ['Shipped'], transitions: [{ from: 'Placed', to: 'Paid', label: 'pay' }, { from: 'Paid', to: 'Shipped', label: 'ship' }] }];
  fs.writeFileSync(ovPath, JSON.stringify(ov));
  cb(t, 'build', '--out', out);
  const bp = readBp(out), tr = bp.edges.filter(e => e.kind === 'transition');
  assert.equal(bp.nodes.filter(n => n.kind === 'state').length, 3);
  assert.deepEqual(tr.map(e => e.label).sort(), ['pay', 'ship']);
  assert.ok(bp.nodes.find(n => n.kind === 'state' && n.label === 'Shipped').terminal);
});
