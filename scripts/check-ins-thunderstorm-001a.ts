/**
 * INS-THUNDERSTORM-001A replacement — national classification policy.
 * Synthetic fixtures only. No production database.
 *   npx tsx scripts/check-ins-thunderstorm-001a.ts
 */
import { readFileSync } from 'fs';
import { resolve } from 'path';
import assert from 'node:assert/strict';
import {
  decideDiscovery,
  decideFromProvider,
  discoverySafeSpecialties,
  licenseNumbersFromProvider,
  matchesExactIdentity,
  nationalInsurersMayFillAsk,
  planDiscoveryPage,
  type DiscoveryDecision,
  type DiscoveryInput,
} from '../lib/national/classification/discovery-policy';
import {
  consumerDiscoveryLicenseOrClause,
  exactLicenseSearchOrClause,
  expressibleGeneralAgencyOrClause,
} from '../lib/directory/discovery-license-filter';
import { licenseVerifiedPhrase } from '../lib/insurance/verification-levels';
import { sourceLicenseEntries } from '../lib/national/classification/promotion-guard';

const errors: string[] = [];

function check(name: string, fn: () => void) {
  try {
    fn();
  } catch (error) {
    errors.push(`${name}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

function decision(input: DiscoveryInput): DiscoveryDecision {
  return decideDiscovery(input);
}

interface Fixture {
  id: string;
  slug: string;
  name: string;
  npn: string;
  county: string;
  input: DiscoveryInput;
  licenseNumbers: string[];
}

function fixture(partial: Omit<Fixture, 'licenseNumbers'> & { licenseNumbers?: string[] }): Fixture {
  return {
    licenseNumbers: partial.licenseNumbers ?? ['L000001'],
    ...partial,
  };
}

check('Florida agency, title, and unmapped', () => {
  assert.equal(decision({ jurisdiction: 'FL', licenseTypes: ['AGENCY LICENSE'] }).discoveryClass, 'agency');
  assert.equal(
    decision({ jurisdiction: 'Florida', licenseTypes: ['  agency   license '] }).discoveryClass,
    'agency'
  );
  const title = decision({
    jurisdiction: 'FL',
    licenseTypes: ['TITLE INS AGENCY - CORP OR FIRM'],
  });
  assert.equal(title.discoveryClass, 'title');
  assert.equal(title.generalAgencyDiscovery, false);
  assert.equal(title.schemaType, null);
  assert.equal(
    decision({ jurisdiction: 'FL', licenseTypes: ['NONRESIDENT TITLE AGENCY'] }).discoveryClass,
    'title'
  );
  assert.equal(decision({ jurisdiction: 'FL', licenseTypes: ['SERVICE WARRANTY'] }).discoveryClass, 'excluded');
  assert.equal(decision({ jurisdiction: 'FL', licenseTypes: ['NOT A REAL CLASS'] }).discoveryClass, 'held');
  assert.equal(
    decision({
      jurisdiction: 'FL',
      licenseTypes: ['AGENCY LICENSE', 'SERVICE WARRANTY'],
    }).discoveryClass,
    'agency'
  );
  assert.equal(
    decision({
      jurisdiction: 'FL',
      licenseTypes: ['NOT A REAL CLASS'],
      categories: ['AGENCY LICENSE', 'core_agency'],
    }).discoveryClass,
    'held'
  );
});

check('Texas agency, title, and known non-agency classes', () => {
  for (const type of [
    'General Lines Agency',
    'Life Agency',
    'Pers Lines Prop and Cas Agency',
    'County Mutual Agency',
  ]) {
    assert.equal(decision({ jurisdiction: 'TX', licenseTypes: [type] }).discoveryClass, 'agency', type);
  }
  assert.equal(decision({ jurisdiction: 'TX', licenseTypes: ['Title Agency'] }).discoveryClass, 'title');
  assert.equal(
    decision({ jurisdiction: 'TX', licenseTypes: ['Title Direct Operations'] }).discoveryClass,
    'title'
  );
  for (const type of [
    'Limited Lines Agency',
    'Surplus Lines Agency',
    'Managing General Agency',
    'Reinsurance Broker',
    'Adjuster',
    'LI Agy Not Exceeding $25,000',
  ]) {
    const result = decision({ jurisdiction: 'TX', licenseTypes: [type] });
    assert.equal(result.generalAgencyDiscovery, false, type);
    assert.notEqual(result.discoveryClass, 'agency', type);
  }
});

check('Nevada resident firms are not held for missing non-resident qualifications', () => {
  const resident = decision({
    jurisdiction: 'NV',
    licenseTypes: ['Resident Producer Firm'],
    qualifications: [],
    residency: 'resident',
  });
  assert.equal(resident.discoveryClass, 'agency');
  const limitedResident = decision({
    jurisdiction: 'NV',
    licenseTypes: ['Resident Producer Firm'],
    qualifications: ['Limited Lines'],
    residency: 'resident',
  });
  assert.equal(limitedResident.discoveryClass, 'agency');
});

check('Nevada non-resident firms need a core qualification', () => {
  assert.equal(
    decision({
      jurisdiction: 'NV',
      licenseTypes: ['Non-Resident Producer Firm'],
      qualifications: ['Casualty'],
      residency: 'non_resident',
    }).discoveryClass,
    'agency'
  );
  const limited = decision({
    jurisdiction: 'NV',
    licenseTypes: ['Non-Resident Producer Firm'],
    qualifications: ['Limited Lines'],
    residency: 'non_resident',
  });
  assert.equal(limited.discoveryClass, 'held');
  assert.equal(limited.indexable, false);
  assert.equal(limited.robots, 'noindex, follow');
  assert.equal(
    decision({
      jurisdiction: 'NV',
      licenseTypes: ['Non-Resident Producer Firm'],
      residency: 'non_resident',
    }).discoveryClass,
    'held'
  );
  assert.equal(
    decision({ jurisdiction: 'NV', licenseTypes: ['Resident Title Agency'] }).discoveryClass,
    'title'
  );
  assert.equal(
    decision({ jurisdiction: 'NV', licenseTypes: ['Non-Resident Title Agency'] }).discoveryClass,
    'title'
  );
  assert.equal(
    decision({ jurisdiction: 'NV', licenseTypes: ['Non-Resident Surplus Lines Broker'] }).generalAgencyDiscovery,
    false
  );
});

check('Ohio evaluates every semicolon token and ignores a generic Agency label', () => {
  assert.equal(
    decision({ jurisdiction: 'OH', licenseTypes: ['Something; Major Lines'] }).discoveryClass,
    'agency'
  );
  assert.equal(
    decision({ jurisdiction: 'OH', licenseTypes: ['Major Lines; Title'] }).discoveryClass,
    'agency'
  );
  assert.equal(decision({ jurisdiction: 'OH', licenseTypes: ['Title'] }).discoveryClass, 'title');
  assert.equal(
    decision({ jurisdiction: 'OH', licenseTypes: ['Title Insurance Marketing Rep'] }).discoveryClass,
    'title'
  );
  const generic = decision({ jurisdiction: 'OH', licenseTypes: ['Agency'] });
  assert.equal(generic.discoveryClass, 'held');
  assert.equal(generic.schemaType, null);
  assert.notEqual(
    decision({ jurisdiction: 'OH', licenseTypes: ['Limited Lines; Agency'] }).discoveryClass,
    'agency'
  );
  const stored = sourceLicenseEntries({
    state: 'OH',
    licenseNumber: 'OH100001',
    licenseTypes: ['Limited Lines; Major Lines'],
    verificationUrl: 'https://example.test',
    source: 'Ohio Department of Insurance',
    checkedAt: '2026-08-01T00:00:00.000Z',
    notes: 'fixture',
  });
  assert.deepEqual(
    stored.map((entry) => entry.type),
    ['Limited Lines', 'Major Lines']
  );
  assert.equal(stored.every((entry) => entry.license_number === 'OH100001'), true);
  assert.equal(stored.some((entry) => entry.type === 'Agency'), false);
});

check('Mississippi and Vermont producer records stay neutral', () => {
  const ms = decision({ jurisdiction: 'MS', licenseTypes: ['Insurance Producer Entity'] });
  // Published and on their own state's lists, but never an agency or a sitemap row.
  assert.equal(ms.discoveryClass, 'neutral');
  assert.equal(ms.generalAgencyDiscovery, false);
  assert.equal(ms.indexable, true);
  assert.equal(ms.sitemapEligible, false);
  assert.equal(ms.exactSearchEligible, true);
  assert.equal(ms.schemaType, null);
  const vt = decision({
    jurisdiction: 'VT',
    licenseTypes: ['Insurance Producer'],
    qualifications: ['Life', 'Accident and Health or Sickness'],
  });
  assert.equal(vt.discoveryClass, 'neutral');
  assert.equal(vt.generalAgencyDiscovery, false);
  assert.equal(vt.presentedClassifications.includes('Life'), true);
});

check('exact identity scans every license and keeps leading zeros', () => {
  const numbers = ['W000999', 'L125571'];
  assert.equal(matchesExactIdentity({ name: 'Other Agency', licenseNumbers: numbers }, 'L125571'), true);
  assert.equal(matchesExactIdentity({ name: 'Other Agency', licenseNumbers: numbers }, 'l125571'), true);
  assert.equal(matchesExactIdentity({ name: 'Other Agency', licenseNumbers: numbers }, 'L 125571'), true);
  assert.equal(matchesExactIdentity({ name: 'Other Agency', licenseNumbers: numbers }, 'L1255710'), false);
  assert.equal(matchesExactIdentity({ name: 'Other Agency', licenseNumbers: numbers }, 'W000999'), true);
  assert.equal(
    matchesExactIdentity({ name: 'Other Agency', licenseNumbers: ['000123'] }, '123'),
    false
  );
  assert.equal(
    matchesExactIdentity({ name: 'Other Agency', licenseNumbers: ['000123'] }, '000123'),
    true
  );
  assert.equal(
    matchesExactIdentity({ name: '121 Financial Credit Union', licenseNumbers: ['000123'] }, '121 financial credit union'),
    true
  );
  const providerNumbers = licenseNumbersFromProvider({
    license_number: 'W000999',
    licenses: [
      { license_number: 'W000999' },
      { license_number: 'L125571' },
    ],
  });
  assert.deepEqual(providerNumbers, ['W000999', 'L125571']);
  assert.equal(
    matchesExactIdentity({ name: 'Secondary', licenseNumbers: providerNumbers }, 'L125571'),
    true
  );
});

check('held and excluded records stay searchable and out of discovery pages', () => {
  const held = decision({ jurisdiction: 'FL', licenseTypes: ['FLOOBY'] });
  assert.equal(held.exactSearchEligible, true);
  assert.equal(held.sitemapEligible, false);
  assert.equal(held.robots, 'noindex, follow');
  const excluded = decision({ jurisdiction: 'TX', licenseTypes: ['Surplus Lines Agency'] });
  assert.equal(excluded.sitemapEligible, false);
  assert.equal(
    matchesExactIdentity({ name: 'Held Record LLC', licenseNumbers: ['L125571'] }, 'Held Record LLC'),
    true
  );
});

check('named fixtures and city pages agree before pagination', () => {
  const rows: Fixture[] = [
    fixture({
      id: 'duval-agency',
      slug: 'duval-agency',
      name: 'Duval Agency',
      npn: '100',
      county: 'duval',
      input: { jurisdiction: 'FL', licenseTypes: ['AGENCY LICENSE'] },
    }),
    fixture({
      id: 'duval-warranty',
      slug: 'duval-warranty',
      name: 'Duval Warranty',
      npn: '101',
      county: 'duval',
      input: { jurisdiction: 'FL', licenseTypes: ['HOME WARRANTY'] },
    }),
    fixture({
      id: 'orange-agency',
      slug: 'orange-agency',
      name: 'Orange Agency',
      npn: '102',
      county: 'orange',
      input: { jurisdiction: 'FL', licenseTypes: ['AGENCY LICENSE'] },
    }),
    fixture({
      id: 'broward-agency',
      slug: 'broward-agency',
      name: 'Broward Agency',
      npn: '103',
      county: 'broward',
      input: { jurisdiction: 'FL', licenseTypes: ['AGENCY LICENSE'] },
    }),
    fixture({
      id: 'broward-held',
      slug: 'broward-held',
      name: 'Broward Unknown',
      npn: '104',
      county: 'broward',
      input: { jurisdiction: 'FL', licenseTypes: ['UNMAPPED'] },
    }),
    fixture({
      id: 'palm-agency',
      slug: 'palm-agency',
      name: 'Palm Agency',
      npn: '105',
      county: 'palm beach',
      input: { jurisdiction: 'FL', licenseTypes: ['AGENCY LICENSE'] },
    }),
    fixture({
      id: 'credit-union',
      slug: '121-financial-credit-union',
      name: '121 Financial Credit Union',
      npn: '106',
      county: 'duval',
      input: { jurisdiction: 'FL', licenseTypes: ['CREDIT UNION CHARTER'], categories: ['agency'] },
      licenseNumbers: ['CU121'],
    }),
    fixture({
      id: 'accelerated-title',
      slug: 'accelerated-title-solutions',
      name: 'Accelerated Title Solutions',
      npn: '107',
      county: 'orange',
      input: { jurisdiction: 'FL', licenseTypes: ['TITLE INS AGENCY - CORP OR FIRM'] },
      licenseNumbers: ['T555'],
    }),
  ];

  for (const county of ['duval', 'orange', 'broward', 'palm beach']) {
    const page = planDiscoveryPage(
      rows.filter((row) => row.county === county),
      (row) => decision(row.input),
      0,
      24
    );
    assert.equal(page.total, page.page.length);
    assert.equal(page.page.every((row) => decision(row.input).generalAgencyDiscovery), true);
    assert.equal(page.page.some((row) => row.id === 'credit-union' || row.id === 'accelerated-title'), false);
  }

  const credit = rows.find((row) => row.id === 'credit-union')!;
  const creditDecision = decision(credit.input);
  assert.equal(creditDecision.discoveryClass, 'held');
  assert.equal(creditDecision.schemaType, null);
  assert.equal(matchesExactIdentity({ name: credit.name, licenseNumbers: credit.licenseNumbers }, '121 Financial Credit Union'), true);
  assert.equal(credit.slug, '121-financial-credit-union');

  const title = rows.find((row) => row.id === 'accelerated-title')!;
  const titleDecision = decision(title.input);
  assert.equal(titleDecision.discoveryClass, 'title');
  assert.equal(titleDecision.schemaType, null);
  assert.equal(titleDecision.generalAgencyDiscovery, false);
  assert.equal(matchesExactIdentity({ name: title.name, licenseNumbers: title.licenseNumbers }, 'Accelerated Title Solutions'), true);

  const mixed = [
    ...Array.from({ length: 5 }, (_, index) =>
      fixture({
        id: `agency-${index}`,
        slug: `agency-${index}`,
        name: `Agency ${index}`,
        npn: '900',
        county: 'duval',
        input: { jurisdiction: 'FL', licenseTypes: ['AGENCY LICENSE'] },
        licenseNumbers: [`A${index}`],
      })
    ),
    ...Array.from({ length: 4 }, (_, index) =>
      fixture({
        id: `held-${index}`,
        slug: `held-${index}`,
        name: `Held ${index}`,
        npn: '900',
        county: 'duval',
        input: { jurisdiction: 'FL', licenseTypes: ['UNMAPPED'] },
        licenseNumbers: [`H${index}`],
      })
    ),
  ];
  const first = planDiscoveryPage(mixed, (row) => decision(row.input), 0, 2);
  const last = planDiscoveryPage(mixed, (row) => decision(row.input), 2, 2);
  assert.equal(first.total, 5);
  assert.equal(first.page.length, 2);
  assert.equal(last.total, 5);
  assert.equal(last.page.length, 1);
  assert.equal(first.page.every((row) => row.id.startsWith('agency-')), true);
});

check('same NPN does not merge separate license records', () => {
  const shared = [
    fixture({
      id: 'fl-license',
      slug: 'fl-license',
      name: 'Shared NPN Florida',
      npn: '555',
      county: 'duval',
      input: { jurisdiction: 'FL', licenseTypes: ['AGENCY LICENSE'] },
      licenseNumbers: ['FL1'],
    }),
    fixture({
      id: 'oh-license',
      slug: 'oh-license',
      name: 'Shared NPN Ohio',
      npn: '555',
      county: 'franklin',
      input: { jurisdiction: 'OH', licenseTypes: ['Major Lines'] },
      licenseNumbers: ['OH1'],
    }),
  ];
  const page = planDiscoveryPage(shared, (row) => decision(row.input), 0, 10);
  assert.equal(page.total, 2);
  assert.deepEqual(
    page.page.map((row) => row.id),
    ['fl-license', 'oh-license']
  );
});

check('Medicare is not inferred for a Jacksonville agency', () => {
  const jacksonville = decision({
    jurisdiction: 'FL',
    licenseTypes: ['AGENCY LICENSE'],
    categories: ['medicare'],
  });
  assert.deepEqual(jacksonville.inferredSpecialties, []);
  assert.equal(jacksonville.discoveryClass, 'agency');
  const specialties = discoverySafeSpecialties(
    jacksonville,
    ['Medicare Specialists', 'Agency', 'Health'],
    []
  );
  assert.equal(specialties.includes('Agency'), true);
  assert.equal(specialties.some((item) => /medicare/i.test(item)), false);
  assert.equal(specialties.some((item) => /health/i.test(item)), false);
});

check('location-specific Ask does not accept a national insurer fill', () => {
  assert.equal(nationalInsurersMayFillAsk({ state: 'FL', city: 'Jacksonville' }), false);
  assert.equal(nationalInsurersMayFillAsk({ state: 'FL', city: 'Orlando' }), false);
  assert.equal(nationalInsurersMayFillAsk({ city: 'Broward' }), false);
  assert.equal(nationalInsurersMayFillAsk({ city: 'Palm Beach' }), false);
  assert.equal(nationalInsurersMayFillAsk({ state: 'NJ' }), false);
  assert.equal(nationalInsurersMayFillAsk({}), true);
});

check('saved profile identity is not rewritten and held profiles stay noindex', () => {
  const saved = {
    id: 'provider-saved-1',
    slug: '121-financial-credit-union',
    name: '121 Financial Credit Union',
    state: 'FL',
    license_state: 'FL',
    license_number: 'CU121',
    licenses: [{ state: 'FL', type: 'CREDIT UNION CHARTER', license_number: 'CU121' }],
    insurance_types: ['health'],
    specialties: ['Medicare Specialists'],
  };
  const result = decideFromProvider(saved);
  assert.equal(saved.slug, '121-financial-credit-union');
  assert.equal(saved.id, 'provider-saved-1');
  assert.equal(result.discoveryClass, 'held');
  assert.equal(result.indexable, false);
  assert.equal(result.schemaType, null);
});

check('live directory SQL stays the Florida predicate; the class allow-list is not applied', () => {
  const live = consumerDiscoveryLicenseOrClause();
  assert.equal(live.includes('license_info.is.null'), true);
  assert.equal(live.includes('AGENCY LICENSE'), true);
  assert.equal(live.includes('Major Lines'), false);
  const proposed = expressibleGeneralAgencyOrClause();
  assert.equal(proposed.includes('license_info.is.null'), false);
  assert.equal(proposed.includes('Major Lines'), true);
  assert.equal(proposed.includes('Resident Producer Firm'), true);
  assert.equal(proposed.includes('Insurance Producer Entity'), false);
  assert.match(proposed, /and\(license_info\.cs\..*Non-Resident Producer Firm/);
  const queries = readFileSync(resolve(process.cwd(), 'lib/providers/queries.ts'), 'utf8');
  assert.equal(queries.includes('expressibleGeneralAgencyOrClause'), false);
  const exact = exactLicenseSearchOrClause('L125571');
  assert.equal(exact.includes('name.ilike.L125571'), true);
  assert.equal(exact.includes('%'), false);
  assert.equal(exact.includes('L125571'), true);
});

check('badge says License on record and sitemap providers stay empty', () => {
  assert.equal(licenseVerifiedPhrase('license_rechecked'), 'License on record');
  const sitemap = readFileSync(resolve(process.cwd(), 'app/sitemap.ts'), 'utf8');
  assert.match(sitemap, /const providers: MetadataRoute\.Sitemap = \[\]/);
  const badge = readFileSync(resolve(process.cwd(), 'lib/insurance/verification-levels.ts'), 'utf8');
  assert.equal(badge.includes('State license verified'), false);
});

if (errors.length) {
  console.error('INS-THUNDERSTORM-001A checks FAILED:');
  for (const error of errors) console.error(' ', error);
  process.exit(1);
}
console.log('INS-THUNDERSTORM-001A checks passed');
