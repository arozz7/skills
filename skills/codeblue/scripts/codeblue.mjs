#!/usr/bin/env node
// CodeBlue — codebase blueprints. Zero-dependency Node CLI (Node 18+).
// Usage: node codeblue.mjs <command> [args]   (see SKILL.md / --help)
import { scan, build, refresh } from './lib/cmd-scan.mjs';
import * as misc from './lib/cmd-misc.mjs';
import { uitest } from './lib/uitest.mjs';

const HELP = `CodeBlue — codebase blueprints (CB)

  CB scan <repo|dir...> [--out <dir>] [--exclude <glob,glob>] [--since 30d]
       [--no-history] [--lite] [--full] [--open] [--deepen] [--engram]
       [--controlm <dir|file>] [--coverage <report|dir>]
       (scan prints the stack assessment and the flags it recommends)
       (--deepen: fetch full history of shallow clones only; --full keeps method nodes in repos > 3000 files)
       (--engram: enrich with engram/graphify tree-sitter AST graph if installed)
  CB digest [--out <dir>] [--security]     -> markdown summary incl. stack assessment
  CB query <term> [--out <dir>] [--callers] [--callees] [--depth N] [--to <id>]
  CB validate [--out <dir>]                -> overlay + blueprint integrity
  CB build [--out <dir>] [--theme light]   -> merge overlay + write index.html
  CB render --out <dir> --type <view> [--scope <id>] [--to <id>] [--depth N]
           [--view '{"type":"architecture"}' | --view-file spec.json] [--theme light] [--file out.svg]
  CB present --out <dir> [--story <id>] [--file deck.html] [--theme light]   -> slide deck (HTML)
  CB stories --out <dir>                   -> list story ids (auto-* and authored)
  CB explain --out <dir> --node <id> [--kind answer|comparison|diagnosis] [--file out.md]
  CB publish --out <dir> [--dest <folder>] [--zip] [--host] [--strip security,authors,env]
  CB refresh --out <dir> [--pull] [--publish] -> re-scan with saved settings + drift report (changes/<stamp>-changes.md)
  CB serve --out <dir> [--port 8765]       -> live session (stories saved to overlay.json)
  CB recent <repo> [--since 14d]           -> session-by-session report
  CB security <paths...> [--fail-on high] [--json] [--no-history]
  CB uitest --out <dir> [--sample N] [--grep <text>] [--headed] [--browser <path>]
`;

const [cmd, ...args] = process.argv.slice(2);

try { main(); } catch (e) { console.error('CB error:', e.message); process.exit(1); }

function main() {
  switch (cmd) {
    case 'scan': scan(args); return;
    case 'digest': return misc.cmdDigest(args);
    case 'query': return misc.cmdQuery(args);
    case 'validate': return misc.cmdValidate(args);
    case 'build': return build(args);
    case 'render': return misc.cmdRender(args);
    case 'present': return misc.cmdPresent(args);
    case 'stories': return misc.cmdStories(args);
    case 'explain': return misc.cmdExplain(args);
    case 'publish': return misc.cmdPublish(args);
    case 'refresh': return refresh(args);
    case 'serve': return misc.cmdServe(args);
    case 'recent': return misc.cmdRecent(args);
    case 'security': return misc.cmdSecurity(args);
    case 'uitest': return uitest(args);
    default:
      console.log(HELP);
      if (cmd && cmd !== '--help' && cmd !== 'help') process.exit(1);
  }
}
