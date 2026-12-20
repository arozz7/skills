// Stack assessment, Oracle/PL-SQL lineage, Control-M and measured coverage — all on synthetic fixtures.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { cb, tmpdir, write, readBp } from './helpers.mjs';
import { assessStack } from '../scripts/lib/stack.mjs';
import { parseCoverage, applyCoverage } from '../scripts/lib/coverage.mjs';

const POM = `<project><dependencies>
<dependency><groupId>org.springframework.boot</groupId><artifactId>spring-boot-starter-web</artifactId></dependency>
<dependency><groupId>com.oracle.database.jdbc</groupId><artifactId>ojdbc8</artifactId></dependency>
<dependency><groupId>org.junit.jupiter</groupId><artifactId>junit-jupiter</artifactId></dependency></dependencies>
<build><plugins><plugin><artifactId>jacoco-maven-plugin</artifactId></plugin></plugins></build></project>`;
const JACOCO = `<?xml version="1.0"?><report name="x"><package name="com/acme/orders">
<sourcefile name="OrderService.java"><counter type="LINE" missed="2" covered="8"/></sourcefile>
<sourcefile name="Unused.java"><counter type="LINE" missed="5" covered="0"/></sourcefile></package></report>`;
const CTRLM_XML = `<DEFTABLE><FOLDER FOLDER_NAME="NIGHTLY" DATACENTER="dc1">
<JOB JOBNAME="LOAD_ORDERS" DESCRIPTION="Load orders" CMDLINE="sh load_orders.sh" APPLICATION="ORD"><OUTCOND NAME="ORDERS_LOADED" ODATE="ODAT" SIGN="+"/></JOB>
<JOB JOBNAME="BUILD_REPORT" CMDLINE="java -jar acme-reports-1.2.jar run.sql_summary" ><INCOND NAME="ORDERS_LOADED" ODATE="ODAT" AND_OR="A"/></JOB></FOLDER></DEFTABLE>`;
const PKB = `CREATE OR REPLACE PACKAGE BODY ORD_PKG AS
  PROCEDURE PLACE(p_id NUMBER) IS BEGIN
    INSERT INTO ORDERS (ID) VALUES (p_id);
    AUDIT_PKG.LOG_EVENT('placed');
  END;
  PROCEDURE CANCEL(p_id NUMBER) IS BEGIN
    UPDATE ORDERS SET STATUS = 'X' WHERE ID = p_id;
    PLACE(p_id);
  END;
END ORD_PKG;
/`;

function dbFixture(t) {
  const r = path.join(t, 'dbrepo');
  write(r, 'tables/orders.tab', 'CREATE TABLE ACME.ORDERS (\n ID NUMBER(10) NOT NULL PRIMARY KEY,\n CUSTOMER_ID NUMBER REFERENCES CUSTOMERS(ID),\n STATUS VARCHAR2(10)\n);\nGRANT SELECT, INSERT ON ACME.ORDERS TO APP_ROLE;\n');
  write(r, 'tables/customers.tab', 'CREATE TABLE ACME.CUSTOMERS (ID NUMBER PRIMARY KEY, NAME VARCHAR2(50));\n');
  write(r, 'views/v_orders.vw', 'CREATE OR REPLACE VIEW V_ORDERS AS SELECT o.ID, c.NAME FROM ORDERS o JOIN CUSTOMERS c ON c.ID = o.CUSTOMER_ID;\n');
  write(r, 'packages/ord_pkg.pkb', PKB);
  write(r, 'packages/audit_pkg.pkb', 'CREATE OR REPLACE PACKAGE BODY AUDIT_PKG AS\n PROCEDURE LOG_EVENT(p VARCHAR2) IS BEGIN INSERT INTO AUDIT_LOG (MSG) VALUES (p); END;\nEND AUDIT_PKG;\n');
  write(r, 'triggers/trg.trg', 'CREATE OR REPLACE TRIGGER TRG_ORD BEFORE UPDATE ON ORDERS FOR EACH ROW BEGIN NULL; END;\n');
  return r;
}

test('stack assessment recognises a Spring + Oracle + JaCoCo service and recommends flags', () => {
  const t = tmpdir(); const r = path.join(t, 'svc');
  write(r, 'pom.xml', POM);
  write(r, 'src/main/java/com/acme/orders/OrderService.java', 'package com.acme.orders;\npublic class OrderService { public void place() {} }\n');
  write(r, 'src/test/java/com/acme/orders/OrderServiceTest.java', 'class OrderServiceTest {}\n');
  write(r, 'target/site/jacoco/jacoco.xml', JACOCO);
  write(r, 'ops/controlm/nightly.xml', CTRLM_XML);
  const s = assessStack(r, { repoName: 'svc' });
  assert.equal(s.languages[0].lang, 'Java');
  for (const f of ['Spring Boot']) assert.ok(s.frameworks.some(x => x.name === f), f);
  assert.ok(s.databases.includes('Oracle'));
  assert.ok(s.testFrameworks.includes('JUnit'));
  assert.equal(s.shape, 'backend service');
  assert.ok(s.schedulers.some(x => x.name === 'Control-M'));
  const flags = s.recommend.map(x => x.flag).join(' | ');
  assert.match(flags, /--controlm ops\/controlm/);
  assert.match(flags, /--coverage target\/site\/jacoco\/jacoco\.xml/);
});

test('stack assessment: React + Express app, and honest notes for shallow-parsed languages', () => {
  const t = tmpdir(); const r = path.join(t, 'web');
  write(r, 'package.json', JSON.stringify({ dependencies: { react: '18', express: '4' }, devDependencies: { vitest: '1' } }));
  write(r, 'src/a.ts', 'export const a = 1;\n'); write(r, 'main.go', 'package main\nfunc main(){}\n'.repeat(40));
  write(r, '.github/workflows/ci.yml', 'name: ci\n');
  const s = assessStack(r);
  assert.equal(s.shape, 'full-stack application');
  assert.ok(s.ci.includes('GitHub Actions') && s.testFrameworks.includes('Vitest'));
  assert.ok(s.notes.some(n => /Go/.test(n)), 'Go is flagged as generic parsing');
});

test('scan prints the stack assessment and stores it; digest shows it', () => {
  const t = tmpdir(); const r = path.join(t, 'svc'); const o = path.join(t, 'o');
  write(r, 'pom.xml', POM); write(r, 'src/A.java', 'class A {}\n'); write(r, 'ops/nightly.xml', CTRLM_XML);
  const out = cb(t, 'scan', r, '--no-history', '--out', o);
  assert.match(out, /backend service/);
  assert.match(out, /--controlm ops/);
  assert.ok(readBp(o).stack.svc);
  assert.match(cb(t, 'digest', '--out', o), /## Stack assessment[\s\S]*Spring Boot/);
});

test('Oracle / PL-SQL: tables, keys, views, packages, triggers and call lineage', () => {
  const t = tmpdir(); const r = dbFixture(t); const o = path.join(t, 'o');
  cb(t, 'scan', r, '--no-history', '--out', o);
  const bp = readBp(o); const E = (a, b, k) => bp.edges.some(e => e.from.includes(a) && e.to.includes(b) && e.kind === k);
  const orders = bp.nodes.find(n => n.id === 'table:dbrepo:ORDERS');
  assert.equal(orders.schema, 'ACME');
  assert.ok(orders.columns.find(c => c.name === 'ID').pk);
  assert.equal(orders.columns.find(c => c.name === 'CUSTOMER_ID').fk, 'CUSTOMERS.ID');
  assert.ok(orders.grants.some(g => /SELECT/.test(g.priv) && g.to === 'APP_ROLE'));
  assert.ok(E('table:dbrepo:ORDERS', 'table:dbrepo:CUSTOMERS', 'fk'));
  assert.ok(bp.nodes.find(n => n.id === 'table:dbrepo:V_ORDERS').isView);
  assert.ok(E('V_ORDERS', 'table:dbrepo:CUSTOMERS', 'reads'));
  assert.ok(E('#ORD_PKG.PLACE', 'table:dbrepo:ORDERS', 'writes'));
  assert.ok(E('#ORD_PKG.PLACE', '#AUDIT_PKG.LOG_EVENT', 'call'), 'cross-package call');
  assert.ok(E('#ORD_PKG.CANCEL', '#ORD_PKG.PLACE', 'call'), 'local call inside a package');
  assert.ok(E('#TRG_ORD', 'table:dbrepo:ORDERS', 'triggers'));
  assert.deepEqual(cb(t, 'validate', '--out', o).match(/OK/) && 'ok', 'ok');
});

test('services link to the procedures and tables they use; JDBC URLs become data sources', () => {
  const t = tmpdir(); const db = dbFixture(t); const o = path.join(t, 'o');
  const svc = path.join(t, 'svc');
  write(svc, 'src/OrderDao.java', `class OrderDao {
  void place(){ conn.prepareCall("{call ORD_PKG.PLACE(?)}"); jdbc.query("SELECT ID FROM ORDERS o JOIN CUSTOMERS c ON 1=1", m); }
  String url = "jdbc:oracle:thin:@//dbhost.example.com:1521/ORCL";
}`);
  write(svc, 'src/main/resources/OrderMapper.xml', '<mapper namespace="x"><update id="u">UPDATE ORDERS SET STATUS = #{s}</update></mapper>');
  cb(t, 'scan', svc, db, '--no-history', '--out', o);
  const bp = readBp(o); const E = (a, b, k) => bp.edges.some(e => e.from.includes(a) && e.to.includes(b) && e.kind === k);
  assert.ok(E('svc/src/OrderDao.java', '#ORD_PKG.PLACE', 'call'), '{call PKG.PROC}');
  assert.ok(E('svc/src/OrderDao.java', 'table:dbrepo:ORDERS', 'reads'));
  assert.ok(E('OrderMapper.xml', 'table:dbrepo:ORDERS', 'writes'), 'MyBatis XML');
  assert.ok(bp.nodes.some(n => n.kind === 'ds' && /oracle/.test(n.id)), 'JDBC data source node');
});

test('Control-M: XML, Jobs-as-Code JSON and CSV exports build folders, jobs, conditions and code links', () => {
  const t = tmpdir(); const o = path.join(t, 'o'); const repo = path.join(t, 'jobs');
  write(repo, 'bin/load_orders.sh', '#!/bin/sh\necho hi\n');
  write(repo, 'sql/ref.sql', 'SELECT 1 FROM ORDERS;');
  write(path.join(t, 'cm'), 'nightly.xml', CTRLM_XML);
  write(path.join(t, 'cm'), 'jac.json', JSON.stringify({ Folder1: { Type: 'Folder', JobJ: { Type: 'Job:Command', Command: 'echo x', eventsToAdd: { Type: 'AddEvents', Events: [{ Event: 'J_DONE' }] } }, JobK: { Type: 'Job:Script', FileName: 'k.sh', FilePath: '/opt', eventsToWaitFor: { Type: 'WaitForEvents', Events: [{ Event: 'J_DONE' }] } } } }));
  write(path.join(t, 'cm'), 'report.csv', 'Job Name,Folder,Command Line,In Conditions,Out Conditions\nCSV_A,CSVF,run a,,"C_OUT"\nCSV_B,CSVF,run b,C_OUT,\n');
  write(path.join(t, 'cm'), 'sql.ini', '[sql_summary]\nSELECT COUNT(*) FROM ORDERS;\n');
  dbFixture(t); // supplies the ORDERS table to link INI SQL against
  cb(t, 'scan', repo, path.join(t, 'dbrepo'), '--no-history', '--controlm', path.join(t, 'cm'), '--out', o);
  const bp = readBp(o); const E = (a, b, k) => bp.edges.some(e => e.from.includes(a) && e.to.includes(b) && e.kind === k);
  assert.ok(bp.nodes.some(n => n.id === 'job:cm:NIGHTLY/LOAD_ORDERS'));
  assert.ok(bp.nodes.some(n => n.id === 'folder:cm:Folder1') && bp.nodes.some(n => n.id === 'job:cm:CSVF/CSV_B'));
  assert.ok(E('LOAD_ORDERS', 'BUILD_REPORT', 'cond'), 'out condition -> in condition (XML)');
  assert.ok(E('JobJ', 'JobK', 'cond'), 'events (JSON)');
  assert.ok(E('CSV_A', 'CSV_B', 'cond'), 'conditions (CSV)');
  assert.ok(E('LOAD_ORDERS', 'file:jobs/bin/load_orders.sh', 'runs'), 'job -> script in a scanned repo');
  assert.ok(E('BUILD_REPORT', 'table:dbrepo:ORDERS', 'reads'), 'INI SQL -> table');
  assert.match(cb(t, 'digest', '--out', o), /Scheduling \(Control-M\)/);
  cb(t, 'render', '--out', o, '--type', 'schedule', '--file', path.join(t, 's.svg'));
  assert.match(fs.readFileSync(path.join(t, 's.svg'), 'utf8'), /LOAD_ORDERS/);
  assert.match(cb(t, 'scan', repo, '--no-history', '--controlm', path.join(t, 'nope'), '--out', o), /not found/);
});

test('measured coverage (JaCoCo, lcov, Cobertura, istanbul) overrides the estimate', () => {
  const t = tmpdir();
  write(t, 'jacoco.xml', JACOCO);
  write(t, 'lcov.info', 'SF:src/a.js\nLF:10\nLH:5\nend_of_record\nSF:src/b.js\nLF:4\nLH:0\nend_of_record\n');
  write(t, 'cob.xml', '<coverage><packages><package><classes><class name="m" filename="pkg/m.py" line-rate="0.5"><lines><line number="1" hits="1"/><line number="2" hits="0"/></lines></class></classes></package></packages></coverage>');
  write(t, 'coverage-summary.json', JSON.stringify({ total: {}, '/abs/proj/src/c.js': { lines: { total: 10, covered: 9, pct: 90 } } }));
  assert.deepEqual([...parseCoverage(path.join(t, 'jacoco.xml'))], [['com/acme/orders/OrderService.java', { covered: 8, total: 10 }], ['com/acme/orders/Unused.java', { covered: 0, total: 5 }]]);
  const f = id => ({ id, kind: 'file', facts: { testStatus: 'untested' } });
  const bp = { nodes: ['file:r/src/main/java/com/acme/orders/OrderService.java', 'file:r/src/main/java/com/acme/orders/Unused.java', 'file:r/src/a.js', 'file:r/src/b.js', 'file:r/pkg/m.py', 'file:r/src/c.js'].map(f), edges: [] };
  const res = applyCoverage(bp, ['jacoco.xml', 'lcov.info', 'cob.xml', 'coverage-summary.json'].map(x => path.join(t, x)));
  assert.equal(res.files, 6);
  const get = id => bp.nodes.find(n => n.id.endsWith(id)).facts;
  assert.equal(get('OrderService.java').coverage.pct, 80); assert.equal(get('OrderService.java').testStatus, 'direct');
  assert.equal(get('Unused.java').testStatus, 'untested');
  assert.equal(get('src/a.js').testStatus, 'direct'); assert.equal(get('src/b.js').testStatus, 'untested');
  assert.equal(get('m.py').coverage.pct, 50); assert.equal(get('src/c.js').coverage.pct, 90);
});

test('scan applies coverage reports found in the repo, and --coverage points elsewhere', () => {
  const t = tmpdir(); const r = path.join(t, 'cv'); const o = path.join(t, 'o');
  write(r, 'src/a.js', 'function a(){}\nmodule.exports={a}\n');
  write(r, 'coverage/lcov.info', 'SF:src/a.js\nLF:10\nLH:9\nend_of_record\n');
  cb(t, 'scan', r, '--no-history', '--out', o);
  assert.equal(readBp(o).nodes.find(n => n.id === 'file:cv/src/a.js').facts.coverage.pct, 90);
  write(t, 'other/lcov.info', 'SF:src/a.js\nLF:10\nLH:1\nend_of_record\n');
  cb(t, 'scan', r, '--no-history', '--coverage', path.join(t, 'other'), '--out', o);
  assert.equal(readBp(o).nodes.find(n => n.id === 'file:cv/src/a.js').facts.coverage.pct, 10);
});

test('large repos switch to lite mode automatically; --full keeps method nodes', () => {
  const t = tmpdir(); const r = path.join(t, 'big'); const o = path.join(t, 'o');
  for (let i = 0; i < 3010; i++) fs.mkdirSync(path.join(r, 'd' + (i % 30)), { recursive: true }), fs.writeFileSync(path.join(r, 'd' + (i % 30), `f${i}.js`), `function fn${i}(){}\n`);
  assert.match(cb(t, 'scan', r, '--no-history', '--out', o), /lite mode/);
  assert.equal(readBp(o).nodes.filter(n => n.kind === 'sym').length, 0);
  cb(t, 'scan', r, '--no-history', '--full', '--out', o);
  assert.ok(readBp(o).nodes.filter(n => n.kind === 'sym').length > 3000);
});
