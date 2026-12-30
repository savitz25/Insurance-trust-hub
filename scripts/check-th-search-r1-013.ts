import {GET as specialistGet,POST as specialistPost} from '../app/api/specialist-execution/v2/route';
import {Footer} from '../components/footer';
import { applyDirectoryZipScope } from "../lib/providers/directory-scope";
import { GET as askGet } from "../app/api/ask/route";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AskInsuranceResultView } from "../components/ask-insurance-result";
import {
  executeInsuranceAsk,
  executeInsuranceRequest,
  publicAskPayload,
  withInsuranceSource,
} from "../lib/insurance-ask/execute";
import { executeSpecialistV2 } from "../lib/specialist-execution/v2";
import { fixtureSource, ids, insurerFixture } from "./fixtures/insurance-r13";
import {
  planInsuranceRequest,
  readInsuranceRequest,
} from "../lib/insurance-ask/request";
import {
  matchSourceName,
  escapeNamePattern,
} from "../lib/insurance-ask/name-match";
import { askCacheKey } from "../lib/insurance-ask/cache";
import { OFFICIAL_RECOVERY, recoveryFor } from "../lib/insurance-ask/recovery";
import assert from "node:assert/strict";
import { interpretInsuranceAskQuery as parse } from "../lib/insurance-ask/interpret";
let pass = 0,
  fail = 0;
function check(name: string, fn: () => void) {
  try {
    fn();
    pass++;
    console.log("PASS", name);
  } catch (e) {
    fail++;
    console.error("FAIL", name, String(e));
  }
}
check("known insurer source abbreviation stays a name", () => {
  const q = parse("Research CITIZENS PROP INS CORP").query;
  assert.equal(q.nameQuery, "CITIZENS PROP INS CORP");
  assert.notEqual(q.entityClass, "agency");
});
check("agency name plus state retains name", () =>
  assert.equal(
    parse("Research Gulfstream Insurance Agency LLC in Florida").query
      .nameQuery,
    "Gulfstream Insurance Agency LLC",
  ),
);
check("brand does not assume agency", () =>
  assert.equal(parse("Research State Farm").query.entityClass, undefined),
);
check("near me has executable ZIP refinement", () =>
  assert.equal(parse("insurance agency near me").query.refinement, "zip"),
);
check("Boca requested location remains visible", () =>
  assert.match(
    JSON.stringify(parse("insurance agency in Boca Raton Florida").query),
    /Boca Raton/i,
  ),
);
check("homeowners context retained as unresolved directory criterion", () =>
  assert.match(
    JSON.stringify(parse("homeowners insurance agency in ZIP 33441").query),
    /homeowners/i,
  ),
);
// TH-DISCOVERY-PARITY-001B: homeowners/auto are still never invented as an official agency LOA,
// but the whole request no longer fails closed to a zero-provider dead end -- it executes as the
// real FL agency query with an honest "not established" product disclosure retained on the query
// (see product-intent.ts). This supersedes this check's original SQA-009-era expectation.
check("statewide homeowners is a real FL agency query, product disclosed not invented as an LOA", () => {
  const q = parse("homeowners insurance agencies in Florida").query;
  assert.equal(q.mode, "entity");
  assert.equal(q.entityClass, "agency");
  assert.equal(q.jurisdiction?.state, "FL");
  assert.deepEqual(q.requestedProduct, ["homeowners"]);
  assert.equal(q.linesOfAuthority, undefined);
  assert.ok(q.conditions?.some((c) => c.value === "homeowners" && c.outcome === "UNSUPPORTED"));
});
check("word-order homeowners variant still executes with disclosure", () => {
  const q = parse("Florida homeowners insurance agencies").query;
  assert.equal(q.mode, "entity");
  assert.deepEqual(q.requestedProduct, ["homeowners"]);
  assert.equal(q.linesOfAuthority, undefined);
});
check("auto product-intent variant also executes the real FL agency query", () => {
  const q = parse("auto insurance agencies in Florida").query;
  assert.equal(q.mode, "entity");
  assert.equal(q.entityClass, "agency");
  assert.deepEqual(q.requestedProduct, ["auto"]);
  assert.equal(q.linesOfAuthority, undefined);
});
check("homeowners count executes the real FL count with product disclosure", () => {
  const q = parse("how many homeowners insurance agencies in Florida").query;
  assert.equal(q.mode, "count");
  assert.equal(q.entityClass, "agency");
  assert.deepEqual(q.requestedProduct, ["homeowners"]);
});
check("unspecified-product FL agencies remain a credential cohort", () => {
  const q = parse("Show insurance agencies credentialed in Florida.").query;
  assert.equal(q.mode, "entity");
  assert.equal(q.entityClass, "agency");
  assert.equal(q.jurisdiction?.state, "FL");
  assert.equal(q.requestedProduct, undefined);
});
check("CTRL_CENSUS exact founder string remains unspecified-product FL cohort", () => {
  const q = parse("insurance agencies in Florida").query;
  assert.equal(q.mode, "entity");
  assert.equal(q.entityClass, "agency");
  assert.equal(q.jurisdiction?.state, "FL");
  assert.equal(q.coverageState, "KNOWN");
  assert.equal(q.requestedProduct, undefined);
  assert.equal(q.linesOfAuthority, undefined);
});
check("TX life remains official LOA, not unresolved product", () => {
  const q = parse("life insurance agencies in Texas").query;
  assert.equal(q.mode, "entity");
  assert.deepEqual(q.linesOfAuthority, ["Life"]);
  assert.equal(q.requestedProduct, undefined);
  assert.notEqual(q.coverageState, "UNSUPPORTED");
});
check("CTRL_FL_PC agencies phrasing stays official Property + Casualty", () => {
  const q = parse("Florida agencies with Property and Casualty authority").query;
  assert.equal(q.mode, "entity");
  assert.equal(q.entityClass, "agency");
  assert.deepEqual(q.linesOfAuthority, ["Property", "Casualty"]);
  assert.equal(q.coverageState, "PARTIAL");
  assert.equal(q.requestedProduct, undefined);
});
check("CTRL_FL_PC bare authority phrasing stays official LOA path", () => {
  const q = parse("Florida Property & Casualty authority").query;
  assert.equal(q.mode, "entity");
  assert.equal(q.entityClass, "agency");
  assert.deepEqual(q.linesOfAuthority, ["Property", "Casualty"]);
  assert.equal(q.jurisdiction?.state, "FL");
  assert.equal(q.coverageState, "PARTIAL");
  assert.equal(q.requestedProduct, undefined);
  assert.notEqual(q.refinement, "class");
});
check("official LOA count without a class still fail-closes", () => {
  const q = parse("how many with Property and Casualty authority in Florida").query;
  assert.equal(q.mode, "fail_closed");
  assert.equal(q.entityClass, undefined);
  assert.match(q.failReason ?? "", /entity class/i);
});
check("appointed with invokes evidence", () => {
  const q = parse("is NPN 10391484 appointed with State Farm?").query;
  assert.equal(q.evidenceFamily, "appointment");
  assert.equal(q.appointerName, "State Farm");
});
check("address preserves its semantic jurisdiction", () =>
  assert.deepEqual(parse("agencies located in Florida").query.jurisdiction, {
    state: "FL",
    meaning: "recorded_address_state",
  }),
);
check("NOT_ACQUIRED preserves class and state", () => {
  const q = parse("licensed insurance agencies in Colorado").query;
  assert.equal(q.entityClass, "agency");
  assert.equal(q.jurisdiction?.state, "CO");
});
check("overlong cannot truncate to valid identity", () =>
  assert.equal(
    parse("Find NPN 10391484 " + "x".repeat(180)).query.mode,
    "fail_closed",
  ),
);
check("NPN exact preserved without class assumption", () => {
  const q = parse("Find NPN 10391484").query;
  assert.equal(q.identifier?.value, "10391484");
  assert.equal(q.entityClass, undefined);
});
check("NAIC exact stays insurer", () =>
  assert.equal(
    parse("Find insurer NAIC code 10064").query.entityClass,
    "insurer",
  ),
);

async function test(name: string, fn: () => Promise<void>) {
  try {
    await fn();
    pass++;
    console.log("PASS", name);
  } catch (e) {
    fail++;
    console.error("FAIL", name, String(e));
  }
}
async function main() {
  check('bare agency-name case normalization retains identity intent',()=>assert.equal(parse('gulfstream insurance agency llc').query.nameQuery,'gulfstream insurance agency llc'));

  check('long name retains every meaningful token and digit',()=>assert.equal(matchSourceName('Alpha Beta Gamma Delta Epsilon Zeta Theta Iota Kappa 42 Insurance Agency','Alpha Beta Gamma Delta Epsilon Zeta Theta Iota Kappa 99 Insurance Agency'),null));

  await test('structured HTTP validates full input and duplicate parameters',async()=>{for(const url of ['https://example.com/api?q='+encodeURIComponent('NPN 10391484 '+'x'.repeat(180)),'https://example.com/api?q=NPN+10391484&q=NAIC+10064'])assert.equal((await specialistGet(new Request(url))).status,400);assert.equal((await specialistPost(new Request('https://example.com/api',{method:'POST',body:'null',headers:{'Content-Type':'application/json'}}))).status,400)});
  await test('direct Wave-1 publication status is not a credential status',async()=>{const r=await executeSpecialistV2({queryType:'cohort',entityClass:'legal_insurer'});assert.ok(r.body.rows.length);assert.ok(r.body.rows.every(x=>x.credentialStatus===null&&x.credentialJurisdiction===null))});

  check('actual footer markup cannot nest links and remount first search',()=>{const html=renderToStaticMarkup(createElement(Footer));let open=0;for(const token of html.matchAll(/<a\b[^>]*>|<\/a>/g)){if(token[0].startsWith('</'))open--;else {assert.equal(open,0,'Nested anchor breaks hydration');open++;}}assert.equal(open,0);assert.match(html,/Insurance Trust Hub home/)});

  const source = fixtureSource();
  await withInsuranceSource(
    source.db,
    async () => {
      await test("exact NPN uses equality and source class, no profile", async () => {
        const r = await executeInsuranceAsk("Find NPN 10391484");
        assert.equal(r.results[0]?.entityId, ids.agency);
        assert.equal(r.results[0]?.href, null);
        assert.equal(r.results[0]?.npn, "10391484");
        assert.ok(
          source.calls.some((c) =>
            c.filters.some(
              (f) => f[0] === "eq" && f[1] === "npn" && f[2] === "10391484",
            ),
          ),
        );
      });
      await test("spaced NPN full value", async () =>
        assert.equal(
          (await executeInsuranceAsk("NPN 1039 1484")).results[0]?.entityId,
          ids.agency,
        ));
      await test("exact miss no broadening and official action", async () => {
        const n = source.calls.length,
          r = await executeInsuranceAsk("NPN 9999999999");
        assert.equal(r.terminalState, "NO_MATCH");
        assert.equal(r.results.length, 0);
        assert.ok(r.recoveryActions?.some((a) => a.type === "OFFICIAL_SOURCE"));
        assert.ok(
          source.calls
            .slice(n)
            .every((c) => c.filters.some((f) => f[1] === "npn")),
        );
      });
      await test("exact NAIC uses legal insurer fixture only", async () => {
        const n = source.calls.length,
          r = await executeInsuranceAsk("Find insurer NAIC code 10064");
        assert.equal(r.results[0]?.entityClass, "insurer");
        assert.equal(r.results[0]?.naicCode, "10064");
        assert.equal(r.results[0]?.credentialStatus, null);
        assert.equal(r.results[0]?.credentialJurisdiction, null);
        assert.equal(source.calls.length, n);
      });
      await test("NAIC miss cannot use agency name", async () => {
        const r = await executeInsuranceAsk("NAIC 99999");
        assert.equal(r.results.length, 0);
        assert.equal(r.terminalState, "NO_MATCH");
      });
      await test("explicit agency class and source legal name evidence", async () => {
        const r = await executeInsuranceAsk(
          "Research Acme Insurance Agency LLC",
        );
        assert.ok(r.results.every((c) => c.entityClass === "agency"));
        assert.equal(
          r.results[0]?.matchEvidence?.method,
          "normalized_exact_name",
        );
        assert.equal(
          r.results[0]?.matchEvidence?.value,
          "ACME INSURANCE AGENCY LLC",
        );
        assert.match(r.results[0]?.whyMatched ?? "", /legal_name/);
      });
      await test("bare source agency name cannot become directory", async () => {
        const r = await executeInsuranceAsk("Acme Insurance Agency LLC");
        assert.equal(r.parsed.query.nameQuery, "Acme Insurance Agency LLC");
        assert.ok(r.results.every((x) => x.matchEvidence));
      });
      await test("explicit legal insurer remains insurer", async () => {
        const r = await executeInsuranceAsk("Research Acme Insurance Company");
        assert.equal(r.results.length, 1);
        assert.equal(r.results[0]?.entityClass, "insurer");
      });
      await test("ambiguous brand retains distinct classes and selection", async () => {
        const r = await executeInsuranceAsk("Research Acme Insurance");
        assert.equal(r.terminalState, "NEEDS_CLARIFICATION");
        assert.ok(r.results.some((c) => c.entityClass === "agency"));
        assert.ok(r.results.some((c) => c.entityClass === "insurer"));
        assert.ok(r.results.every((c) => c.selectionHref));
        assert.ok(r.results.length <= 10);
      });
      await test("selected candidate revalidated original task and conditions", async () => {
        const r = await executeInsuranceAsk(
          "Research Acme Insurance Agency licensed in Florida",
          1,
          20,
          { selected: ids.agency },
        );
        assert.equal(r.results[0]?.entityId, ids.agency);
        assert.equal(r.parsed.query.requestedTask, "credential");
        assert.equal(r.parsed.query.conditions?.[0]?.value, "FL");
        assert.equal(r.results[0]?.credentialJurisdiction, "FL");
      });
      await test("tampered candidate not attached", async () => {
        const r = await executeInsuranceAsk(
          "Research Acme Insurance Company",
          1,
          20,
          { selected: ids.agency },
        );
        assert.equal(r.results.length, 0);
        assert.equal(r.terminalState, "NEEDS_CLARIFICATION");
      });
      await test("person name never becomes agency search", async () => {
        const n = source.calls.length,
          r = await executeInsuranceAsk("Research John Smith insurance agent");
        assert.equal(r.results.length, 0);
        assert.equal(r.parsed.query.entityClass, "person");
        assert.equal(source.calls.length, n);
      });
      await test("public person exact identity has no profile", async () => {
        const r = await executeInsuranceAsk("NPN 7654321");
        assert.equal(r.results[0]?.entityClass, "person");
        assert.equal(r.results[0]?.href, null);
      });
      await test("usable ZIP refinement keeps product and original city", async () => {
        const r = await executeInsuranceAsk(
          "homeowners insurance agency in Boca Raton Florida",
          1,
          20,
          { zip: "33441" },
        );
        assert.equal(r.parsed.query.mode, "directory");
        assert.equal(r.parsed.query.directoryZip, "33441");
        assert.match(
          r.parsed.query.directoryContext?.requestedLocation ?? "",
          /Boca/,
        );
        assert.ok(
          r.parsed.query.directoryContext?.requestedInsuranceContext.includes(
            "homeowners",
          ),
        );
        assert.ok(r.parsed.query.directoryContext?.unresolvedConditions.length);
        assert.equal(r.parsed.query.linesOfAuthority, undefined);
      });
      await test("directory is never canonical graph rows", async () => {
        const n = source.calls.length,
          r = await executeInsuranceAsk("insurance agencies in ZIP 33441");
        assert.equal(source.calls.length, n);
        assert.equal(r.results.length, 0);
        assert.equal(r.terminalState, "DIRECTORY_HANDOFF");
        assert.match(r.provenance.grain, /Directory/);
        assert.equal(r.counts.length, 0);
      });
      await test("credential FL applied before pagination independently of office", async () => {
        const r = await executeInsuranceAsk(
          "insurance agencies credentialed in Florida",
        );
        assert.deepEqual(
          r.results.map((c) => c.entityId),
          [ids.agency],
        );
        assert.equal(r.results[0]?.credentialJurisdiction, "FL");
      });
      // TH-DISCOVERY-PARITY-001B: "homeowners insurance agencies in Florida" no longer dead-ends
      // before touching the source -- it executes the real FL agency query (same rows as
      // "insurance agencies credentialed in Florida" above, since homeowners is never turned into
      // an LOA filter) and discloses that homeowners specialization is not established, rather than
      // hiding real inventory behind a zero-provider "capability limitation."
      await test("homeowners FL agencies execute the real FL agency query, product disclosed not invented", async () => {
        const n = source.calls.length;
        const r = await executeInsuranceAsk(
          "homeowners insurance agencies in Florida",
        );
        assert.equal(r.parsed.query.mode, "entity");
        assert.deepEqual(
          r.results.map((c) => c.entityId),
          [ids.agency],
        );
        assert.deepEqual(r.parsed.query.requestedProduct, ["homeowners"]);
        assert.equal(r.parsed.query.linesOfAuthority, undefined);
        assert.ok(source.calls.length > n);
        assert.ok(
          r.limitations.some((l) => /not asserted to be .*-specific/i.test(l)),
          "top-level result discloses homeowners is not established, not silently satisfied",
        );
      });
      await test("word-order homeowners variant executes the same disclosed general agency query", async () => {
        const n = source.calls.length;
        const r = await executeInsuranceAsk("Florida homeowners insurance agencies");
        assert.equal(r.parsed.query.mode, "entity");
        assert.deepEqual(r.results.map((c) => c.entityId), [ids.agency]);
        assert.deepEqual(r.parsed.query.requestedProduct, ["homeowners"]);
        assert.equal(r.parsed.query.linesOfAuthority, undefined);
        assert.ok(source.calls.length > n);
        assert.ok(r.limitations.some((l) => /not asserted to be homeowners-specific/i.test(l)));
      });
      await test("auto product-intent variant also executes the real FL agency query", async () => {
        const n = source.calls.length;
        const r = await executeInsuranceAsk("auto insurance agencies in Florida");
        assert.equal(r.parsed.query.mode, "entity");
        assert.deepEqual(r.parsed.query.requestedProduct, ["auto"]);
        assert.deepEqual(
          r.results.map((c) => c.entityId),
          [ids.agency],
        );
        assert.ok(source.calls.length > n);
        assert.ok(r.limitations.some((l) => /not asserted to be auto-specific/i.test(l)));
      });
      await test("homeowners count returns the general agency grain, never a product-qualified count", async () => {
        const n = source.calls.length;
        const r = await executeInsuranceAsk("how many homeowners insurance agencies in Florida");
        assert.equal(r.parsed.query.mode, "count");
        assert.deepEqual(r.parsed.query.requestedProduct, ["homeowners"]);
        assert.equal(r.parsed.query.linesOfAuthority, undefined);
        assert.equal(r.results.length, 0);
        assert.deepEqual(r.counts, [{ label: "Agency identities with attached FL credentials", value: 1, grain: "canonical agency entity" }]);
        assert.ok(source.calls.length > n);
        assert.ok(r.limitations.some((l) => /not asserted to be homeowners-specific/i.test(l)));
      });
      await test("specialist preserves disclosed product discovery instead of returning unresolved_product", async () => {
        const r = await executeSpecialistV2({ query: "homeowners insurance agencies in Florida" });
        assert.equal(r.status, 200);
        assert.equal(r.body.resultState, "SUPPORTED_RESULTS");
        assert.equal(r.body.error, undefined);
        assert.equal(r.body.rows[0]?.entityClass, "agency");
        assert.deepEqual(r.body.queryInterpretation.requestedProduct, ["homeowners"]);
        assert.ok(r.body.limitations.some((l) => /not asserted to be homeowners-specific/i.test(l)));
      });
      await test("consumer HTML /ask params (empty filters + from=) still execute PI_HO", async () => {
        const r = await executeInsuranceRequest(
          new URLSearchParams({
            q: "homeowners insurance agencies in Florida",
            entity: "",
            state: "",
            loa: "",
            evidence: "",
            from: "/",
          }),
        );
        assert.notEqual(r.terminalState, "INVALID_INPUT");
        assert.doesNotMatch(r.parsed.query.failReason ?? "", /one value for each supported request parameter/i);
        assert.equal(r.parsed.query.mode, "entity");
        assert.deepEqual(r.parsed.query.requestedProduct, ["homeowners"]);
        assert.deepEqual(r.results.map((c) => c.entityId), [ids.agency]);
        assert.ok(r.limitations.some((l) => /not asserted to be homeowners-specific/i.test(l)));
      });
      await test("consumer HTML /ask params still ranking-refuse CTRL_BEST", async () => {
        const r = await executeInsuranceRequest(
          new URLSearchParams({
            q: "Which insurance agency is the best in Florida?",
            entity: "",
            state: "",
            loa: "",
            evidence: "",
            from: "/tools",
          }),
        );
        assert.equal(r.parsed.query.mode, "fail_closed");
        assert.equal(r.coverageState, "UNSUPPORTED");
        assert.equal(r.results.length, 0);
        assert.match(r.parsed.query.failReason ?? "", /does not rank/i);
        assert.notEqual(r.terminalState, "INVALID_INPUT");
      });
      await test("unspecified-product control still returns the FL agency cohort", async () => {
        const r = await executeInsuranceAsk(
          "Show insurance agencies credentialed in Florida.",
        );
        assert.equal(r.parsed.query.mode, "entity");
        assert.equal(r.results[0]?.entityId, ids.agency);
        assert.equal(r.parsed.query.requestedProduct, undefined);
      });
      await test("CTRL_CENSUS exact founder string still returns the FL agency cohort", async () => {
        const r = await executeInsuranceAsk("insurance agencies in Florida");
        assert.equal(r.parsed.query.mode, "entity");
        assert.equal(r.coverageState, "KNOWN");
        assert.equal(r.parsed.query.requestedProduct, undefined);
        assert.equal(r.results[0]?.entityId, ids.agency);
        assert.notEqual(r.terminalState, "CAPABILITY_LIMITATION");
      });
      await test("CTRL_TX_LIFE official Life path is not unresolved product", async () => {
        const r = await executeInsuranceAsk("life insurance agencies in Texas");
        assert.equal(r.parsed.query.mode, "entity");
        assert.deepEqual(r.parsed.query.linesOfAuthority, ["Life"]);
        assert.equal(r.parsed.query.requestedProduct, undefined);
        assert.notEqual(r.coverageState, "UNSUPPORTED");
        assert.notEqual(r.terminalState, "CAPABILITY_LIMITATION");
        assert.equal(r.results[0]?.entityId, ids.other);
      });
      await test("CTRL_FL_PC official authority path is not unresolved product", async () => {
        const n = source.calls.length;
        const r = await executeInsuranceAsk(
          "Florida agencies with Property and Casualty authority",
        );
        assert.equal(r.parsed.query.mode, "entity");
        assert.deepEqual(r.parsed.query.linesOfAuthority, ["Property", "Casualty"]);
        assert.equal(r.parsed.query.requestedProduct, undefined);
        assert.equal(r.coverageState, "PARTIAL");
        assert.notEqual(r.terminalState, "CAPABILITY_LIMITATION");
        assert.ok(source.calls.length > n);
      });
      await test("CTRL_FL_PC bare authority phrasing executes official LOA path", async () => {
        const r = await executeInsuranceAsk("Florida Property & Casualty authority");
        assert.equal(r.parsed.query.mode, "entity");
        assert.equal(r.parsed.query.entityClass, "agency");
        assert.deepEqual(r.parsed.query.linesOfAuthority, ["Property", "Casualty"]);
        assert.equal(r.parsed.query.requestedProduct, undefined);
        assert.equal(r.coverageState, "PARTIAL");
        assert.notEqual(r.parsed.query.refinement, "class");
      });
      await test("address request cannot become FL credential cohort", async () => {
        const n = source.calls.length,
          r = await executeInsuranceAsk("agencies located in Florida");
        assert.equal(r.results.length, 0);
        assert.equal(source.calls.length, n);
        assert.equal(
          r.parsed.query.jurisdiction?.meaning,
          "recorded_address_state",
        );
        assert.equal(r.coverageState, "UNSUPPORTED");
      });
      await test("domicile remains distinct and unsupported", async () => {
        const r = await executeInsuranceAsk("insurer domiciled in Florida");
        assert.equal(r.parsed.query.domicile, "FL");
        assert.equal(r.coverageState, "UNSUPPORTED");
        assert.equal(r.results.length, 0);
      });
      // TH-DISCOVERY-RESET-001B: bare "<state> insurance company" no longer stonewalls with zero
      // rows -- the unsupported legal-insurer state cohort now broadens immediately to real,
      // explicitly-labeled agency results for the same jurisdiction (reusing listAgencies, the same
      // function already backing "insurance agencies in Florida"), while the original request
      // (entityClass insurer) stays intact in parsed for the interpretation panel.
      await test("bare state insurer cohort broadens to labeled agency results, not zero rows", async () => {
        const r = await executeInsuranceAsk("Florida insurance company");
        assert.equal(r.parsed.query.entityClass, "insurer");
        assert.equal(r.entityClass, "agency");
        assert.equal(r.coverageState, "PARTIAL");
        assert.ok(r.results.length > 0);
        assert.ok(r.results.every((c) => c.entityClass === "agency"));
        assert.equal(r.results[0]?.entityId, ids.agency);
        assert.match(r.limitations.join(" "), /insurance agencies, not a legal insurer/i);
        assert.match(r.results[0]?.whyMatched ?? "", /Broader FL insurance agency/i);
      });
      // Texas was one of the 8 states (texas|new jersey|california|washington|colorado|virginia|
      // new york|illinois) that interpret.ts intercepted into an unconditional fail_closed before
      // ever reaching listInsurers's broadening -- this is the exact stonewall this ticket
      // eliminates. A real TX agency fixture exists, so this exercises the full broadened path.
      await test("bare Texas insurer cohort (previously hard fail_closed) now broadens to labeled agency results", async () => {
        const r = await executeInsuranceAsk("Texas insurance company");
        assert.equal(r.parsed.query.entityClass, "insurer");
        assert.equal(r.parsed.query.coverageState, "NOT_ACQUIRED");
        assert.equal(r.entityClass, "agency");
        assert.equal(r.coverageState, "PARTIAL");
        assert.equal(r.results[0]?.entityId, ids.other);
        assert.ok(r.results.every((c) => c.entityClass === "agency"));
      });
      await test("how many insurance companies in Texas stays a count fail_closed, not a broadened listing", async () => {
        const r = await executeInsuranceAsk(
          "How many insurance companies are licensed in Texas?",
        );
        assert.equal(r.parsed.query.mode, "fail_closed");
        assert.equal(r.results.length, 0);
      });
      // TH-DISCOVERY-RESET-001C: this fixture source has no NJ agency row, so the in-state
      // broadened agency query legitimately returns zero rows -- but that must no longer mean zero
      // providers on the first screen. The published Wave-1 legal-insurer cohort (real, national,
      // always available -- the same data "exact NAIC uses legal insurer fixture only" above reads
      // directly, since this wrapper passes no insurer fixture) is the strongest real broader
      // inventory available, so it must appear immediately, explicitly labeled as broader/national
      // and NOT specific to NJ or Monmouth County -- never implying it satisfies the unavailable
      // local condition.
      await test("insurer cohort with no broader in-state rows falls back to the real national Wave-1 cohort, not zero providers", async () => {
        const r = await executeInsuranceAsk(
          "insurance company Monmouth County New Jersey",
        );
        assert.equal(r.parsed.query.entityClass, "insurer");
        assert.equal(r.parsed.query.jurisdiction?.state, "NJ");
        assert.equal(r.coverageState, "PARTIAL");
        assert.ok(r.results.length > 0, "provider cards must be visible on the first screen, not behind a second click");
        assert.ok(r.results.every((c) => c.entityClass === "insurer"));
        assert.match(r.results[0]?.whyMatched ?? "", /BROADER NATIONAL RESULT -- not specific to NJ/);
        assert.match(
          r.limitations.join(" "),
          /NJ insurance-agency bulk credentials have not been acquired/,
        );
        assert.match(r.limitations.join(" "), /NOT specific to NJ or the requested county/);
      });
      // TH-DISCOVERY-RESET-001B: a structured legal_insurer cohort request with a resolved (non-
      // domicile) state used to hard-stonewall with a bare 422 before ever reaching listInsurers's
      // broadening -- AskTrustHub calls this exact structured shape, not free text. A genuine
      // domicile cohort request has nothing to broaden into and must still return the unsupported
      // error.
      await test('structured legal_insurer cohort with a credential-jurisdiction state broadens instead of a bare 422', async () => {
        const r = await executeSpecialistV2({ queryType: 'cohort', entityClass: 'legal_insurer', geography: { intent: 'CREDENTIAL_JURISDICTION', stateCode: 'FL' } });
        assert.equal(r.status, 200);
        assert.equal(r.body.error, undefined);
        assert.equal(r.body.resultState, 'SUPPORTED_RESULTS');
        assert.ok(r.body.rows.every((x) => x.entityClass === 'agency'));
      });
      await test('structured legal_insurer cohort with a genuine domicile state stays unsupported', async () => {
        const r = await executeSpecialistV2({ queryType: 'cohort', entityClass: 'legal_insurer', geography: { intent: 'DOMICILE', stateCode: 'FL' } });
        assert.equal(r.status, 422);
        assert.equal(r.body.error?.code, 'legal_insurer_state_cohort_unavailable');
      });
      // TH-DISCOVERY-GEN-001: "insurance agent"/"insurance producer" is a provider-category phrase
      // that used to dead-end at parse time (fail_closed, zero providers) purely because individual
      // producers cannot be mass-published. Now broadens to real agencies for the resolved state,
      // exactly like the legal-insurer cohort already does -- never presenting agencies as
      // individual producers.
      await test('bare "insurance agent in <state>" broadens to labeled agency results, not a publication-restricted dead end', async () => {
        const r = await executeInsuranceAsk('insurance agent in Florida');
        assert.equal(r.parsed.query.entityClass, 'person');
        assert.equal(r.entityClass, 'agency');
        assert.equal(r.coverageState, 'PARTIAL');
        assert.ok(r.results.length > 0, 'provider cards must be visible on the first screen');
        assert.ok(r.results.every((c) => c.entityClass === 'agency'));
        assert.match(r.results[0]?.whyMatched ?? '', /not individual producers/i);
        assert.match(r.limitations.join(' '), /individual producer cohorts are not publicly published/i);
      });
      await test('bare "insurance agent" with no geography still shows the real national cohort, not zero providers', async () => {
        const r = await executeInsuranceAsk('insurance agent');
        assert.equal(r.parsed.query.entityClass, 'person');
        assert.ok(r.results.length > 0, 'provider cards must be visible on the first screen even with no geography');
        assert.match(r.results[0]?.whyMatched ?? '', /not individual producers/i);
      });
      await test('structured producer cohort request broadens instead of a bare 422', async () => {
        const r = await executeSpecialistV2({ queryType: 'cohort', entityClass: 'producer', geography: { intent: 'CREDENTIAL_JURISDICTION', stateCode: 'FL' } });
        assert.equal(r.status, 200);
        assert.equal(r.body.error, undefined);
        assert.equal(r.body.resultState, 'SUPPORTED_RESULTS');
        assert.ok(r.body.rows.every((x) => x.entityClass === 'agency'));
      });
      await test("LOA is not appointment or service area", async () => {
        const r = await executeInsuranceAsk(
          "life insurance agencies credentialed in Texas",
        );
        assert.equal(r.results[0]?.entityId, ids.other);
        assert.match(r.results[0]?.whyMatched ?? "", /not an appointment/);
        assert.notEqual(r.results[0]?.evidenceFamily, "appointment");
      });
      await test("appointment requires actual source relationship, not LOA", async () => {
        const r = await executeInsuranceAsk(
          "is NPN 10391484 appointed with Acme Appointing Company?",
        );
        assert.equal(r.terminalState, "EVIDENCE_UNAVAILABLE");
        assert.ok(r.results.every((x) => x.evidenceFamily !== "appointment"));
        assert.match(r.limitations.join(" "), /not.*unauthorized/);
        assert.ok(
          source.calls.some(
            (c) =>
              c.table === "national_relationships" &&
              c.filters.some((f) => f[1] === "to_entity_id"),
          ),
        );
      });
      await test("appointment missing target clarifies", async () => {
        const n = source.calls.length,
          r = await executeInsuranceAsk("Is NPN 10391484 appointed?");
        assert.equal(r.terminalState, "NEEDS_CLARIFICATION");
        assert.equal(source.calls.length, n);
      });
      await test("service territory no substitution", async () => {
        const n = source.calls.length,
          r = await executeInsuranceAsk("agencies serving Florida");
        assert.equal(r.results.length, 0);
        assert.equal(source.calls.length, n);
        assert.match(r.parsed.query.failReason ?? "", /service territory/);
      });
      await test("NOT_ACQUIRED retains state class and relevant action", async () => {
        const r = await executeInsuranceAsk(
          "licensed insurance agencies in Colorado",
        );
        assert.equal(r.coverageState, "NOT_ACQUIRED");
        assert.equal(r.parsed.query.entityClass, "agency");
        assert.equal(r.parsed.query.jurisdiction?.state, "CO");
        assert.equal(r.recoveryActions?.[0]?.destination, "/colorado");
        assert.equal(r.counts.length, 0);
      });
      await test("native URL/API boundary same typed plan", async () => {
        const input = {
          q: "insurance agencies credentialed in Florida",
          state: "TX",
        };
        const r = await executeInsuranceRequest(input);
        const api = publicAskPayload(
          await executeInsuranceRequest(new URLSearchParams(input)),
        );
        assert.deepEqual(
          JSON.parse(JSON.stringify(api.query)),
          JSON.parse(JSON.stringify(r.parsed.query)),
        );
        assert.equal(r.results[0]?.entityId, ids.other);
      });
      await test("actual API route parity and invalid request status", async () => {
        const response = await askGet(
          new Request(
            "https://www.insurancetrusthub.com/api/ask?q=NPN+10391484",
          ),
        );
        const data = await response.json();
        assert.equal(data.results[0]?.npn, "10391484");
        const bad = await askGet(
          new Request(
            "https://www.insurancetrusthub.com/api/ask?q=NPN+10391484&q=NAIC+10064",
          ),
        );
        assert.equal(bad.status, 400);
      });
      await test("real renderer resolves bare city to county directory and states an honest boundary", async () => {
        // TH-DISCOVERY-RESET-001: "Boca Raton Florida" now resolves directly to the
        // palm_beach launch county via resolveFlCityLaunchCounty and no longer needs a
        // ZIP form -- RESULTS FIRST means a bare city + state is enough to search.
        const r = await executeInsuranceAsk(
          "homeowners insurance agency in Boca Raton Florida",
        );
        assert.equal(r.parsed.query.mode, "directory");
        assert.equal(r.parsed.query.directoryLaunchCountyId, "palm_beach");
        assert.equal(r.parsed.query.directoryZip, undefined);
        const html = renderToStaticMarkup(
          createElement(AskInsuranceResultView, { result: r }),
        );
        assert.doesNotMatch(html, /name="zip"/);
        assert.doesNotMatch(html, /Apply ZIP/);
        assert.match(html, /Boca Raton/);
        assert.match(html, /homeowners/);
        assert.match(html, /Local directory research/);
        assert.match(html, /recorded address is not a confirmed service area/);
        assert.doesNotMatch(html, /licensed in ZIP|serves ZIP/);
      });
      await test("real renderer candidate action carries original task", async () => {
        const r = await executeInsuranceAsk("Research Acme Insurance");
        const html = renderToStaticMarkup(
          createElement(AskInsuranceResultView, { result: r }),
        );
        assert.match(html, /Select this identity and continue/);
        assert.match(html, /selected=/);
        assert.match(html, /Research\+Acme\+Insurance/);
      });
      await test('structured candidates expose safe revalidated continuation',async()=>{const r=await executeSpecialistV2({query:'Research Acme Insurance'});assert.equal(r.body.resultState,'AMBIGUOUS_IDENTITIES');assert.ok(r.body.rows.every(x=>x.selectionUrl?.startsWith('/ask?')&&x.matchEvidence));assert.ok(r.body.destinations.some(x=>x.type==='IDENTITY_SELECTION'))});
    await test("structured natural identity equals native", async () => {
        const a = await executeInsuranceAsk("NPN 10391484"),
          b = await executeSpecialistV2({ query: "NPN 10391484" });
        assert.equal(b.body.rows[0]?.npn, a.results[0]?.npn);
        assert.equal(b.body.rows[0]?.entityClass, "agency");
      });
      await test("structured near-me cannot become source zero", async () => {
        const r = await executeSpecialistV2({
          query: "insurance agency near me",
        });
        assert.notEqual(r.body.resultState, "ZERO_MATCHING_ROWS");
        assert.equal(
          r.body.queryInterpretation.terminalState,
          "NEEDS_CLARIFICATION",
        );
      });
      await test("structured directory retains handoff and context", async () => {
        const r = await executeSpecialistV2({
          query: "homeowners insurance agencies in ZIP 33441",
        });
        assert.equal(r.body.rows.length, 0);
        assert.ok(
          r.body.destinations.some(
            (d) =>
              d.type === "DIRECTORY_RESEARCH" && d.url.includes("homeowners"),
          ),
        );
      });
      await test("overlong full request never calls source", async () => {
        const n = source.calls.length,
          r = await executeInsuranceRequest({
            q: "NPN 10391484 " + "x".repeat(180),
          });
        assert.equal(r.terminalState, "INVALID_INPUT");
        assert.equal(source.calls.length, n);
      });
      await test("duplicates and fractional page rejected", async () => {
        assert.equal(
          (await executeInsuranceRequest({ q: ["NPN 10391484", "NAIC 10064"] }))
            .terminalState,
          "INVALID_INPUT",
        );
        assert.equal(
          (await executeInsuranceRequest({ q: "NPN 10391484", page: "1.5" }))
            .terminalState,
          "INVALID_INPUT",
        );
      });
    },
    insurerFixture,
  );
  await test("NPN across classes remains distinct", async () => {
    const f = fixtureSource({ sharedNpn: true });
    await withInsuranceSource(
      f.db,
      async () => {
        const r = await executeInsuranceAsk("NPN 10391484");
        assert.equal(r.results.length, 2);
        assert.equal(r.terminalState, "NEEDS_CLARIFICATION");
        assert.ok(r.results.every((x) => x.selectionHref));
        assert.notEqual(r.results[0]?.entityClass, r.results[1]?.entityClass);
        assert.ok(r.results.every((x) => x.href === null));
      },
      insurerFixture,
    );
  });
  await test("Marketplace requires resolved identity and does not assume person", async () => {
    const f = fixtureSource({ sharedNpn: true });
    await withInsuranceSource(
      f.db,
      async () => {
        const r = await executeInsuranceAsk("NPN 10391484 Marketplace 2026");
        assert.equal(r.terminalState, "NEEDS_CLARIFICATION");
        assert.ok(
          !f.calls.some((c) => c.table === "cms_marketplace_observations"),
        );
        const miss = await executeInsuranceAsk(
          "NPN 9999999999 Marketplace 2026",
        );
        assert.equal(miss.terminalState, "NO_MATCH");
      },
      insurerFixture,
    );
  });
  await test("Marketplace observations preserve source class, not state credential status", async () => {
    const f = fixtureSource();
    f.tables.cms_marketplace_observations = [
      {
        id: "overlay-one",
        npn: "10391484",
        evidence_type: "registration",
        plan_year: "2026",
        status: "Complete",
        source_dataset: "fixture-CMS",
        source_observed_at: "2026-01-03",
        identity_attachment: "exact_npn",
      },
      {
        id: "overlay-two",
        npn: "10391484",
        evidence_type: "termination",
        plan_year: "2026",
        status: "Terminated",
        source_dataset: "fixture-CMS",
        source_observed_at: "2026-01-04",
        identity_attachment: "exact_npn",
      },
    ];
    await withInsuranceSource(
      f.db,
      async () => {
        const r = await executeInsuranceAsk("NPN 10391484 Marketplace 2026");
        assert.ok(
          r.results.every(
            (x) =>
              x.entityClass === "agency" &&
              x.entityId === ids.agency &&
              x.credentialStatus === null,
          ),
        );
        assert.notEqual(r.terminalState, "NEEDS_CLARIFICATION");
        assert.match(r.counts[0]?.label ?? "", /Marketplace observations/);
        assert.match(r.limitations.join(" "), /federal overlay/);
      },
      insurerFixture,
    );
  });
  await test("LOA issuer dataset must establish requested jurisdiction", async () => {
    const f = fixtureSource();
    const row = f.tables.national_entities[1]!;
    row.license_credentials = [
      { id: "tx-no-life", jurisdiction: "TX", loa0: [] },
    ];
    row.loa0 = [
      { official_text: "Life", credential_id: "some-other-state" },
    ];
    await withInsuranceSource(
      f.db,
      async () => {
        const r = await executeInsuranceAsk(
          "life insurance agencies credentialed in Texas",
        );
        assert.equal(r.results.length, 0);
        assert.ok(
          f.calls.some((c) =>
            c.filters.some(
              (x) => x[1] === "loa0.source_dataset",
            ),
          ),
        );
      },
      insurerFixture,
    );
  });
  await test("directory exact address predicate precedes limit; credential geography is irrelevant", async () => {
    const f = fixtureSource();
    f.tables.providers = [
      {
        id: "outside",
        contact: { address: { zip: "33442" } },
        address_zip: "33442",
        states_licensed: ["FL"],
      },
      {
        id: "inside",
        contact: { address: { zip: "33441" } },
        address_zip: "33441",
        states_licensed: ["TX"],
      },
    ];
    const query = f.db.from("providers").select("*");
    const r = await applyDirectoryZipScope(query, "33441").limit(1);
    assert.equal((r.data?.[0] as { id: string })?.id, "inside");
    assert.ok(
      f.calls[0]?.filters.some((x) => x[1] === "address_zip"),
    );
    assert.throws(() => applyDirectoryZipScope(query, "334%"));
  });
  await test("source outage is error, never zero", async () => {
    const f = fixtureSource({ outage: true });
    await assert.rejects(
      () =>
        withInsuranceSource(
          f.db,
          () => executeInsuranceAsk("NPN 10391484"),
          insurerFixture,
        ),
      /source unavailable/,
    );
  });
  check("safe pattern and no generic match", () => {
    assert.equal(
      matchSourceName("insurance agency", "Acme Insurance Agency"),
      null,
    );
    assert.equal(escapeNamePattern("A%_B"), String.raw`A\%\_B`);
  });
  check("cache distinguishes dimensions", () => {
    const parts = ["agency", "FL", "credential", "Life", "33441", 1];
    for (let i = 0; i < parts.length; i++) {
      const next = [...parts];
      next[i] = "different";
      assert.notEqual(askCacheKey(parts), askCacheKey(next));
    }
  });
  check("static official recovery allowlist", () => {
    for (const x of Object.values(OFFICIAL_RECOVERY)) {
      const u = new URL(x.url);
      assert.equal(u.protocol, "https:");
      assert.ok(
        [
          "licenseesearch.fldfs.com",
          "www.tdi.texas.gov",
          "idoi.illinois.gov",
          "content.naic.org",
        ].includes(u.hostname),
      );
      assert.ok(x.checkedAt);
      assert.ok(!u.search);
    }
    assert.equal(
      recoveryFor({
        mode: "fail_closed",
        page: 1,
        entityClass: "agency",
        jurisdiction: { state: "IL", meaning: "credential_jurisdiction" },
      })[0]?.destination,
      "/illinois",
    );
  });
  check("unsupported filter/selection cannot bypass request validation", () => {
    assert.ok(readInsuranceRequest({ q: "x", entity: "carrier" }).error);
    assert.equal(
      planInsuranceRequest("insurance agency near me", 1, { zip: "123" }).query
        .terminalState,
      "INVALID_INPUT",
    );
  });
  for (const kind of ['insurance_group','carrier','consumer_brand']) await test(`unmapped NPN class ${kind} is a limitation, not outage or agency`,async()=>{
    for(const q of ['NPN 10391484','is NPN 10391484 appointed with Acme?','NPN 10391484 marketplace']) {
      const f=fixtureSource();f.tables.national_entities[0]!.entity_kind=kind;
      const r=await withInsuranceSource(f.db,()=>executeInsuranceAsk(q),insurerFixture);
      assert.equal(r.terminalState,'CAPABILITY_LIMITATION');assert.equal(r.coverageState,'PARTIAL');assert.equal(r.results.length,0);assert.equal(r.parsed.query.identifier?.value,'10391484');
      assert.ok(f.calls.every(c=>c.table==='national_entities'));
      const html=renderToStaticMarkup(createElement(AskInsuranceResultView,{result:r}));assert.ok(html.includes('source class'));assert.ok(!html.includes('No matching research identities'));
    }
  });
  console.log({ pass, fail });
  if (fail) process.exitCode = 1;
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
