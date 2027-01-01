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
  discoverySafeCategories,
  discoverySafeSpecialties,
  exactLicenseKey,
  licenseNormalizationCollides,
  licenseNumbersFromProvider,
  matchesExactIdentity,
  nationalInsurersMayFillAsk,
  planDiscoveryPage,
  sameIdentifier,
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
  const unmapped = decision({ jurisdiction: 'FL', licenseTypes: ['NOT A REAL CLASS'] });
  assert.equal(unmapped.discoveryClass, 'held');
  assert.equal(unmapped.classificationEvidence, 'class');
  assert.equal(unmapped.indexable, false);
  const health = decision({ jurisdiction: 'FL', licenseTypes: ['Health'] });
  assert.equal(health.classificationEvidence, 'loa_only');
  assert.equal(health.discoveryClass, 'unresolved');
  assert.notEqual(health.discoveryClass, 'held');
  assert.equal(health.generalAgencyDiscovery, false);
  assert.equal(health.indexable, true);
  assert.equal(health.robots, 'index, follow');
  assert.equal(health.schemaType, 'WebPage');
  assert.notEqual(health.schemaType, 'InsuranceAgency');
  assert.equal(health.sitemapEligible, false);
  assert.equal(health.profileLabel, 'Insurance listing');
  assert.deepEqual(health.presentedClassifications, []);
  const absent = decision({ jurisdiction: 'FL', licenseTypes: [] });
  assert.equal(absent.classificationEvidence, 'absent');
  assert.equal(absent.discoveryClass, 'unresolved');
  assert.equal(absent.schemaType, 'WebPage');
  assert.equal(absent.indexable, true);
  assert.equal(absent.sitemapEligible, false);
  const agencyAndHealth = decision({
    jurisdiction: 'FL',
    licenseTypes: ['AGENCY LICENSE', 'Health'],
  });
  assert.equal(agencyAndHealth.discoveryClass, 'agency');
  assert.equal(agencyAndHealth.classificationEvidence, 'class');
  assert.deepEqual(agencyAndHealth.presentedClassifications, ['AGENCY LICENSE']);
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
  const direct = decision({ jurisdiction: 'TX', licenseTypes: ['Title Direct Operations'] });
  assert.equal(direct.discoveryClass, 'held');
  assert.notEqual(direct.discoveryClass, 'title');
  assert.equal(direct.generalAgencyDiscovery, false);
  assert.equal(direct.indexable, false);
  assert.equal(direct.schemaType, null);
  assert.equal(
    decision({
      jurisdiction: 'TX',
      licenseTypes: ['Title Agency', 'Title Direct Operations'],
    }).discoveryClass,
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
  assert.equal(limited.discoveryClass, 'excluded');
  assert.notEqual(limited.discoveryClass, 'agency');
  assert.notEqual(limited.discoveryClass, 'held');
  assert.equal(limited.indexable, false);
  assert.equal(limited.robots, 'noindex, follow');
  assert.equal(
    decision({
      jurisdiction: 'NV',
      licenseTypes: ['Non-Resident Producer Firm'],
      qualifications: ['Non-Resident Producer Firm', 'Casualty'],
      residency: 'non_resident',
    }).discoveryClass,
    'agency'
  );
  assert.equal(
    decision({
      jurisdiction: 'NV',
      licenseTypes: [],
      qualifications: ['Non-Resident Producer Firm', 'Casualty'],
      residency: 'non_resident',
    }).discoveryClass,
    'agency'
  );
  assert.equal(
    decision({
      jurisdiction: 'NV',
      licenseTypes: ['Non-Resident Producer Firm'],
      qualifications: ['Non-Resident Producer Firm'],
      residency: 'non_resident',
    }).discoveryClass,
    'held'
  );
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
  const plant = decision({ jurisdiction: 'NV', licenseTypes: ['Non-Resident Title Plant'] });
  assert.equal(plant.discoveryClass, 'held');
  assert.notEqual(plant.discoveryClass, 'title');
  assert.equal(plant.generalAgencyDiscovery, false);
  assert.equal(plant.indexable, false);
  assert.equal(
    decision({
      jurisdiction: 'NV',
      licenseTypes: ['Resident Title Agency', 'Non-Resident Title Plant'],
    }).discoveryClass,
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
  assert.equal(ms.discoveryClass, 'producer');
  assert.notEqual(ms.discoveryClass, 'held');
  assert.notEqual(ms.discoveryClass, 'unresolved');
  assert.equal(ms.generalAgencyDiscovery, false);
  assert.equal(ms.indexable, true);
  assert.equal(ms.sitemapEligible, false);
  assert.equal(ms.exactSearchEligible, true);
  assert.equal(ms.schemaType, null);
  assert.equal(ms.profileLabel, 'Producer license on record');
  assert.equal(ms.robots, 'index, follow');
  const stripped = discoverySafeSpecialties(ms, ['Agency', 'Independent Agency', 'Medicare Specialists'], []);
  assert.equal(stripped.includes('Agency'), false);
  assert.equal(stripped.includes('Independent Agency'), false);
  assert.equal(stripped.some((item) => /medicare/i.test(item)), false);
  assert.deepEqual(discoverySafeCategories(ms, ['health', 'life'], []), []);
  const adjuster = decision({ jurisdiction: 'MS', licenseTypes: ['Public Adjuster'] });
  assert.equal(adjuster.discoveryClass, 'excluded');
  assert.equal(adjuster.indexable, false);
  const vt = decision({
    jurisdiction: 'VT',
    licenseTypes: ['Insurance Producer'],
    qualifications: ['Life', 'Accident and Health or Sickness'],
  });
  assert.equal(vt.discoveryClass, 'producer');
  assert.equal(vt.generalAgencyDiscovery, false);
  assert.equal(vt.indexable, true);
  assert.equal(vt.sitemapEligible, false);
  assert.equal(vt.schemaType, null);
  assert.equal(vt.presentedClassifications.includes('Life'), true);
});

check('exact identity scans every license and keeps leading zeros', () => {
  const numbers = ['W000999', 'L125571'];
  assert.equal(matchesExactIdentity({ name: 'Other Agency', licenseNumbers: numbers }, 'L125571'), true);
  assert.equal(matchesExactIdentity({ name: 'Other Agency', licenseNumbers: numbers }, 'l125571'), true);
  assert.equal(matchesExactIdentity({ name: 'Other Agency', licenseNumbers: numbers }, 'L 125571'), true);
  assert.equal(matchesExactIdentity({ name: 'Other Agency', licenseNumbers: numbers }, 'L-125571'), false);
  assert.equal(sameIdentifier('L 125571', 'L125571'), true);
  assert.equal(sameIdentifier('L-125571', 'L125571'), false);
  assert.equal(exactLicenseKey('L-125571'), 'L-125571');
  assert.equal(exactLicenseKey('000123'), '000123');
  assert.equal(licenseNormalizationCollides('L-125571', 'L125571'), true);
  assert.equal(licenseNormalizationCollides('L 125571', 'L125571'), false);
  assert.equal(licenseNormalizationCollides('000123', '123'), false);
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
  const authoritative = decision({ jurisdiction: 'FL', licenseTypes: ['CREDIT UNION CHARTER'] });
  assert.equal(authoritative.discoveryClass, 'held');
  assert.equal(authoritative.classificationEvidence, 'class');
  assert.equal(authoritative.indexable, false);
  assert.equal(authoritative.schemaType, null);
  const result = decideFromProvider(saved);
  assert.equal(saved.slug, '121-financial-credit-union');
  assert.equal(saved.id, 'provider-saved-1');
  assert.equal(result.discoveryClass, 'unresolved');
  assert.equal(result.classificationEvidence, 'loa_only');
  assert.equal(result.indexable, true);
  assert.equal(result.schemaType, 'WebPage');
  assert.notEqual(result.schemaType, 'InsuranceAgency');
  const floridaAgency = decideFromProvider({
    state: 'FL',
    license_state: 'FL',
    license_number: 'E123456',
    licenses: [{ state: 'FL', type: 'Health', license_number: 'E123456' }],
  });
  assert.equal(floridaAgency.discoveryClass, 'unresolved');
  assert.equal(floridaAgency.classificationEvidence, 'loa_only');
  assert.equal(floridaAgency.generalAgencyDiscovery, false);
  assert.equal(floridaAgency.indexable, true);
  assert.equal(floridaAgency.schemaType, 'WebPage');
  assert.deepEqual(floridaAgency.presentedClassifications, []);
  const publicAgencyText = decideFromProvider({
    state: 'FL',
    licenses: [{ state: 'FL', type: 'AGENCY LICENSE', license_number: 'L125571' }],
  });
  assert.equal(publicAgencyText.discoveryClass, 'unresolved');
  assert.equal(publicAgencyText.schemaType, 'WebPage');
  assert.equal(publicAgencyText.generalAgencyDiscovery, false);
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
  const spaced = exactLicenseSearchOrClause('L 125571');
  assert.equal(spaced.includes('L125571'), true);
  const hyphen = exactLicenseSearchOrClause('L-125571');
  assert.equal(hyphen.includes('L-125571'), true);
  assert.equal(hyphen.includes('L125571'), false);
});

check('badge says License on record and sitemap providers stay empty', () => {
  assert.equal(licenseVerifiedPhrase('license_rechecked'), 'License on record');
  const sitemap = readFileSync(resolve(process.cwd(), 'app/sitemap.ts'), 'utf8');
  assert.match(sitemap, /const providers: MetadataRoute\.Sitemap = \[\]/);
  const badge = readFileSync(resolve(process.cwd(), 'lib/insurance/verification-levels.ts'), 'utf8');
  assert.equal(badge.includes('State license verified'), false);
  const profile = readFileSync(resolve(process.cwd(), 'app/providers/[slug]/page.tsx'), 'utf8');
  assert.match(profile, /noIndex: !verified \|\| !discovery\.indexable/);
  assert.match(profile, /Business license class is not stored on this listing/);
  assert.match(profile, /discovery\.schemaType === 'InsuranceAgency'/);
  assert.match(profile, /buildWebPageJsonLd/);
  assert.equal(profile.includes('buildLocalBusinessSchema'), false);
  assert.equal(profile.includes('LocalBusiness'), false);
  const headCount = readFileSync(resolve(process.cwd(), 'lib/dfs/provider-head-count.ts'), 'utf8');
  assert.match(headCount, /DISCOVERY_POLICY_VERSION/);
  assert.match(headCount, /provider-structured-head-count-v2/);
  assert.match(headCount, /provider-state-head-count-v2/);
  const registry = readFileSync(
    resolve(process.cwd(), 'lib/national/classification/types.ts'),
    'utf8'
  );
  assert.match(registry, /CLASSIFICATION_REGISTRY_VERSION = '1\.1\.0'/);
});

check('read-model proposal is unexecuted and does not widen title eligibility', () => {
  const proposal = readFileSync(
    resolve(process.cwd(), 'docs/proposals/INS-THUNDERSTORM-001A-READ-MODEL.md'),
    'utf8'
  );
  assert.match(proposal, /NOT AUTHORIZED/);
  assert.match(proposal, /lines_of_authority/);
  assert.match(proposal, /license_credentials/);
  assert.match(proposal, /do not name-join/i);
  assert.match(proposal, /Title Agency only/);
  assert.match(proposal, /Non-Resident Title Plant/);
  assert.match(proposal, /Title Direct Operations/);
  assert.match(proposal, /dfs_producers/);
  assert.match(proposal, /dfs_provider_promotions/);
  assert.match(proposal, /120851/);
  assert.match(proposal, /4044/);
  assert.match(proposal, /44112/);
  assert.match(proposal, /855/);
  assert.match(proposal, /held records: 9/);
  assert.match(proposal, /DISCOVERY_POLICY_VERSION/);
  assert.equal(proposal.includes('supabase/migrations/'), false);
  const sql = readFileSync(
    resolve(process.cwd(), 'docs/proposals/INS-THUNDERSTORM-001A-READ-MODEL.sql'),
    'utf8'
  );
  assert.match(sql, /NOT AUTHORIZED/);
  assert.match(sql, /discovery_class/);
  assert.match(sql, /dfs_provider_promotions/);
  assert.match(sql, /dfs_producers/);
  assert.match(sql, /not an individual dfs_license_raw row/i);
  assert.match(sql, /120851/);
  assert.match(sql, /4044/);
  assert.match(sql, /44112/);
  assert.match(sql, /855/);
  assert.match(sql, /held records: 9/);
  assert.match(sql, /odi_provider_promotions/);
  assert.match(sql, /nv_provider_promotions/);
  assert.equal(sql.toLowerCase().includes('from public.dfs_license_raw'), false);
  assert.equal(sql.toLowerCase().includes('join public.dfs_license_raw'), false);
  assert.equal(sql.toLowerCase().includes('update public.providers'), false);
  assert.equal(/\b(insert|delete|alter)\b/i.test(sql), false);
});

if (errors.length) {
  console.error('INS-THUNDERSTORM-001A checks FAILED:');
  for (const error of errors) console.error(' ', error);
  process.exit(1);
}
console.log('INS-THUNDERSTORM-001A checks passed');
