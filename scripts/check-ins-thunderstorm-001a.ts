/**
 * INS-THUNDERSTORM-001A replacement — national classification policy.
 * Synthetic fixtures only. No production database.
 *   npx tsx scripts/check-ins-thunderstorm-001a.ts
 */
import { readFileSync } from 'fs';
import { resolve } from 'path';
import assert from 'node:assert/strict';
import {
  APPROVED_DISCOVERY_MEMBERSHIP_COUNTS,
  DISCOVERY_POLICY_VERSION,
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
  assessMembershipProjection,
  browseDiscoveryClass,
  directoryUsesMembershipProjection,
  discoveryProjectionActive,
  discoveryRobotsNoIndex,
  membershipKeepsProfileIndexable,
  projectionStatusAuthorizesActivation,
} from '../lib/national/classification/discovery-projection-gate';
import {
  BACKFILL_START_CURSOR,
  advanceBackfillCursor,
  foldStoredLicenseNumbers,
  planMembershipRefresh,
} from '../lib/national/classification/discovery-refresh';
import {
  BBS_APPROVED_OUT_OF_SCOPE,
  BBS_INSURANCE_PROVIDER_ID,
  FIRST_WIN_APPROVED_OUT_OF_SCOPE,
  FIRST_WIN_INSURANCE_PROVIDER_ID,
  MENLO_TEST_PROVIDER_ID,
  OPERO_MENLO_PROVIDER_ID,
  applyApprovedManualMemberships,
  isApprovedManualProvider,
  isProviderGrainHold,
} from '../lib/national/classification/manual-exceptions';
import {
  consumerDiscoveryLicenseOrClause,
  exactLicenseSearchOrClause,
  exactNameSearchText,
  expressibleGeneralAgencyOrClause,
  isGenericDirectorySearch,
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
  for (const type of [
    'MANAGING GENERAL AGENT',
    'REINSURANCE INTERMEDIARY BROKER',
    'BAIL BOND AGENCY LICENSE',
    'PORTABLE ELECTRONICS OR EYEWEAR - AGENT',
    'CREDIT',
    'RESIDENT TRAVEL INSURANCE',
    'NON RESIDENT MOTOR VEHICLE RENTAL',
    'TITLE AGENT',
  ]) {
    assert.equal(decision({ jurisdiction: 'FL', licenseTypes: [type] }).discoveryClass, 'excluded', type);
  }
  assert.equal(
    decision({ jurisdiction: 'FL', licenseTypes: ['CREDIT UNION CHARTER'] }).discoveryClass,
    'held'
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
  assert.equal(direct.discoveryClass, 'excluded');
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
    'Discount Hthcare Prgm Oper Reg',
    'Life Stlmnt Broker',
    'Life Stlmnt Provider',
    'Life Stlmnt LE Estimator',
  ]) {
    const result = decision({ jurisdiction: 'TX', licenseTypes: [type] });
    assert.equal(result.discoveryClass, 'excluded', type);
    assert.equal(result.generalAgencyDiscovery, false, type);
    assert.notEqual(result.discoveryClass, 'agency', type);
    assert.notEqual(result.discoveryClass, 'held', type);
  }
  assert.equal(
    decision({
      jurisdiction: 'TX',
      licenseTypes: ['Title Direct Operations', 'Casualty'],
    }).discoveryClass,
    'excluded'
  );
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
  assert.equal(plant.discoveryClass, 'excluded');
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
  assert.equal(
    decision({
      jurisdiction: 'NV',
      licenseTypes: ['Non-Resident Producer Firm'],
      qualifications: ['Health'],
      residency: 'non_resident',
    }).discoveryClass,
    'agency'
  );
  assert.equal(
    decision({
      jurisdiction: 'NV',
      licenseTypes: ['Non-Resident Producer Firm'],
      qualifications: ['Var. Annuities/Var. Life'],
      residency: 'non_resident',
    }).discoveryClass,
    'agency'
  );
  assert.equal(
    decision({
      jurisdiction: 'NV',
      licenseTypes: ['Non-Resident Title Plant'],
      qualifications: ['Casualty'],
    }).discoveryClass,
    'excluded'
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
  assert.equal(
    decision({ jurisdiction: 'OH', licenseTypes: ['Third Party Administrator'] }).discoveryClass,
    'excluded'
  );
  assert.equal(
    decision({ jurisdiction: 'OH', licenseTypes: ['Public Insurance Adjuster'] }).discoveryClass,
    'excluded'
  );
  assert.equal(
    decision({ jurisdiction: 'OH', licenseTypes: ['Third Party Administrator; Major Lines'] }).discoveryClass,
    'agency'
  );
  assert.equal(
    decision({ jurisdiction: 'OH', licenseTypes: ['Limited Lines; Agency'] }).discoveryClass,
    'excluded'
  );
  assert.equal(decision({ jurisdiction: 'OH', licenseTypes: ['Temporary'] }).discoveryClass, 'held');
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
  assert.match(profile, /noIndex: !verified \|\| discoveryRobotsNoIndex\(projectionActive, projection\)/);
  assert.equal(profile.includes('!discovery.indexable'), false);
  assert.match(profile, /discoveryProjectionActive\(\)/);
  assert.match(profile, /loadProfileDiscoveryProjection/);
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

check('flag off cannot deindex a profile from an in-memory decision', () => {
  assert.equal(DISCOVERY_POLICY_VERSION, 'ins-thunderstorm-001a-r6');
  assert.equal(browseDiscoveryClass('MS'), 'producer');
  assert.equal(browseDiscoveryClass('VT'), 'producer');
  assert.equal(browseDiscoveryClass('FL'), 'agency');
  assert.equal(browseDiscoveryClass('TX'), 'agency');
  assert.equal(browseDiscoveryClass(null), 'agency');
  assert.equal(
    projectionStatusAuthorizesActivation({
      policy_version: DISCOVERY_POLICY_VERSION,
      backfill_completed_at: '2027-01-02T00:00:00Z',
      counts_verified_at: '2027-01-02T00:00:00Z',
      access_granted_at: '2027-01-02T00:00:00Z',
      refresh_installed_at: '2027-01-02T00:00:00Z',
      final_verified_at: '2027-01-02T00:00:00Z',
    }),
    true
  );
  assert.equal(
    projectionStatusAuthorizesActivation({
      policy_version: DISCOVERY_POLICY_VERSION,
      backfill_completed_at: '2027-01-02T00:00:00Z',
      counts_verified_at: '2027-01-02T00:00:00Z',
      access_granted_at: '2027-01-02T00:00:00Z',
      refresh_installed_at: '2027-01-02T00:00:00Z',
      final_verified_at: null,
    }),
    false
  );
  assert.equal(
    projectionStatusAuthorizesActivation({
      policy_version: DISCOVERY_POLICY_VERSION,
      backfill_completed_at: '2027-01-02T00:00:00Z',
      counts_verified_at: null,
      access_granted_at: '2027-01-02T00:00:00Z',
      refresh_installed_at: '2027-01-02T00:00:00Z',
    }),
    false
  );
  assert.equal(projectionStatusAuthorizesActivation(null), false);
  assert.equal(isProviderGrainHold(BBS_INSURANCE_PROVIDER_ID), true);
  assert.equal(isProviderGrainHold(FIRST_WIN_INSURANCE_PROVIDER_ID), true);
  assert.equal(isProviderGrainHold(OPERO_MENLO_PROVIDER_ID), false);
  const counts = APPROVED_DISCOVERY_MEMBERSHIP_COUNTS;
  assert.equal(
    counts.floridaAgencies + counts.texasAgencies + counts.nevadaAgencies + counts.ohioAgencies,
    counts.eligibleAgencyMemberships
  );
  assert.equal(counts.eligibleAgencyMemberships, 120851);
  assert.equal(counts.mississippiProducers + counts.vermontProducers, counts.producerMemberships);
  assert.equal(counts.producerMemberships, 855);
  assert.equal(counts.heldCensus, 9);
  assert.equal(
    counts.floridaTitle + counts.texasTitle + counts.nevadaTitle + counts.ohioTitle,
    counts.titleMemberships
  );
  assert.equal(
    counts.floridaExcluded + counts.texasExcluded + counts.nevadaExcluded + counts.ohioExcluded,
    counts.excludedMemberships
  );
  assert.equal(
    counts.floridaHeld + counts.texasHeld + counts.nevadaHeld + counts.ohioHeld,
    counts.heldCensus
  );
  assert.equal(BBS_APPROVED_OUT_OF_SCOPE.jurisdiction, 'MO');
  assert.equal(BBS_APPROVED_OUT_OF_SCOPE.licenseNumber, '8407824');
  assert.equal(BBS_APPROVED_OUT_OF_SCOPE.role, 'agent');
  assert.equal(FIRST_WIN_APPROVED_OUT_OF_SCOPE.jurisdiction, 'WA');
  assert.equal(FIRST_WIN_APPROVED_OUT_OF_SCOPE.licenseNumber, '1241805');
  assert.equal(FIRST_WIN_APPROVED_OUT_OF_SCOPE.role, 'Insurance Producer');
  assert.equal(discoveryProjectionActive({}), false);
  assert.equal(
    discoveryProjectionActive({ INS_THUNDERSTORM_001A_DISCOVERY_PROJECTION: 'true' }),
    false
  );
  assert.equal(
    discoveryProjectionActive({ INS_THUNDERSTORM_001A_DISCOVERY_PROJECTION: 'AUTHORIZED' }),
    false
  );
  assert.equal(
    discoveryProjectionActive({ INS_THUNDERSTORM_001A_DISCOVERY_PROJECTION: 'authorized' }),
    true
  );
  const held = decision({ jurisdiction: 'FL', licenseTypes: ['NOT A REAL CLASS'] });
  const excluded = decision({ jurisdiction: 'TX', licenseTypes: ['Title Direct Operations'] });
  const ohioAgencyLabel = decision({ jurisdiction: 'OH', licenseTypes: ['Agency'] });
  const missingNevadaQualifications = decision({
    jurisdiction: 'NV',
    licenseTypes: ['Non-Resident Producer Firm'],
    qualifications: [],
    residency: 'non_resident',
  });
  for (const sample of [held, excluded, ohioAgencyLabel, missingNevadaQualifications]) {
    assert.equal(sample.indexable, false);
    assert.equal(discoveryRobotsNoIndex(false, { status: 'ready', indexable: sample.indexable }), false);
  }
  assert.equal(discoveryRobotsNoIndex(true, null), false);
  assert.equal(discoveryRobotsNoIndex(true, { status: 'absent', indexable: false }), false);
  assert.equal(discoveryRobotsNoIndex(true, { status: 'inactive', indexable: false }), false);
  assert.equal(discoveryRobotsNoIndex(true, { status: 'ready', indexable: true }), false);
  assert.equal(discoveryRobotsNoIndex(true, { status: 'ready', indexable: false }), true);
  assert.equal(discoveryRobotsNoIndex(true, { status: 'stale', indexable: false }), false);
  assert.equal(discoveryRobotsNoIndex(true, { status: 'partial', indexable: false }), false);
  assert.equal(discoveryRobotsNoIndex(true, { status: 'failed', indexable: false }), false);
  assert.equal(
    assessMembershipProjection({
      memberships: [{ discoveryClass: 'held', jurisdiction: 'FL', policyVersion: 'ins-thunderstorm-001a-r4.1' }],
      expectedJurisdictions: ['FL'],
    }).status,
    'stale'
  );
  assert.equal(
    assessMembershipProjection({
      memberships: [{ discoveryClass: 'agency', jurisdiction: 'TX', policyVersion: DISCOVERY_POLICY_VERSION }],
      expectedJurisdictions: ['FL', 'TX'],
    }).status,
    'partial'
  );
  assert.equal(
    assessMembershipProjection({
      memberships: [
        { discoveryClass: 'agency', jurisdiction: 'TX', policyVersion: DISCOVERY_POLICY_VERSION },
        { discoveryClass: 'producer', jurisdiction: 'VT', policyVersion: DISCOVERY_POLICY_VERSION },
      ],
      expectedJurisdictions: ['TX', 'VT', 'CA'],
    }).status,
    'ready'
  );
  assert.equal(assessMembershipProjection({ memberships: [], readError: true }).status, 'failed');
  assert.equal(
    directoryUsesMembershipProjection({
      flagAuthorized: true,
      projectionReady: false,
      exactIdentity: false,
    }),
    false
  );
  assert.equal(
    directoryUsesMembershipProjection({
      flagAuthorized: true,
      projectionReady: true,
      exactIdentity: true,
    }),
    false
  );
  assert.equal(
    directoryUsesMembershipProjection({
      flagAuthorized: false,
      projectionReady: true,
      exactIdentity: false,
    }),
    false
  );
  assert.equal(exactNameSearchText('"Held Record LLC"'), 'Held Record LLC');
  assert.equal(exactNameSearchText('1ST WIN INSURANCE, LLC'), null);
  assert.equal(exactNameSearchText('Smith Insurance LLC'), null);
  assert.equal(exactNameSearchText('insurance company'), null);
  assert.equal(exactNameSearchText('"insurance company"'), null);
  assert.equal(exactNameSearchText('"title company"'), null);
  assert.equal(isGenericDirectorySearch('insurance company'), true);
  assert.equal(exactNameSearchText('miami'), null);
  assert.equal(
    decision({ jurisdiction: 'NV', licenseTypes: ['Resident Insurance Consultant'] }).discoveryClass,
    'excluded'
  );
  assert.equal(
    decision({
      jurisdiction: 'NV',
      licenseTypes: ['Non Resident Producer Firm'],
      qualifications: ['Travel'],
      residency: 'non_resident',
    }).discoveryClass,
    'excluded'
  );
  assert.equal(decision({ jurisdiction: 'TX', licenseTypes: [] }).discoveryClass, 'unresolved');
  const ohioEmpty = decision({ jurisdiction: 'OH', licenseTypes: [] });
  assert.equal(ohioEmpty.discoveryClass, 'held');
  assert.equal(ohioEmpty.classificationEvidence, 'absent');
  assert.equal(decision({ jurisdiction: 'FL', licenseTypes: ['L129848'] }).discoveryClass, 'held');
  assert.equal(decision({ jurisdiction: 'FL', licenseTypes: ['Adjuster'] }).discoveryClass, 'excluded');
  assert.equal(decision({ jurisdiction: 'FL', licenseTypes: ['LIMITED LINES'] }).discoveryClass, 'excluded');
  assert.equal(
    decision({ jurisdiction: 'FL', licenseTypes: ['NONRESIDENT HEALTH'] }).discoveryClass,
    'unresolved'
  );
  assert.equal(
    decision({
      jurisdiction: 'NV',
      licenseTypes: ['Non-Resident Producer Firm'],
      qualifications: ['Non-Resident Producer Firm', 'Limited Portable Electronics'],
      residency: 'non_resident',
    }).discoveryClass,
    'excluded'
  );
  assert.equal(decision({ jurisdiction: 'FL', licenseTypes: ['LEGAL EXPENSE'] }).discoveryClass, 'excluded');
  assert.equal(
    decision({ jurisdiction: 'FL', licenseTypes: ['INDEPENDENT ADJUSTER'] }).discoveryClass,
    'excluded'
  );
  const folded = foldStoredLicenseNumbers(['000123', 'L-125571', 'L 125571', '000123']);
  assert.deepEqual(folded, ['000123', 'L-125571', 'L125571']);
  const ids = [
    '00000000-0000-0000-0000-000000000001',
    '00000000-0000-0000-0000-000000000002',
    '10000000-0000-0000-0000-000000000003',
  ];
  const start = { lastProviderId: BACKFILL_START_CURSOR, rowsWritten: 0, completed: false };
  const firstBatch = advanceBackfillCursor(start, ids, 2);
  assert.deepEqual(firstBatch.writtenIds, [ids[0], ids[1]]);
  assert.equal(firstBatch.state.completed, false);
  const secondBatch = advanceBackfillCursor(firstBatch.state, ids, 2);
  assert.deepEqual(secondBatch.writtenIds, [ids[2]]);
  const done = advanceBackfillCursor(secondBatch.state, ids, 2);
  assert.deepEqual(done.writtenIds, []);
  assert.equal(done.state.completed, true);
  assert.deepEqual(advanceBackfillCursor(done.state, ids, 2).writtenIds, []);
  assert.deepEqual(advanceBackfillCursor(firstBatch.state, ids, 2).writtenIds, [ids[2]]);
  const promoted = planMembershipRefresh(null, {
    jurisdiction: 'TX',
    licenseTypes: ['General Lines Agency'],
    licenseNumbers: ['000123', 'L-125571'],
    sourceTable: 'tdi_producers',
    sourceRecordId: 'row-1',
  });
  assert.equal(promoted.action, 'upsert');
  if (promoted.action === 'upsert') {
    assert.equal(promoted.membership.discoveryClass, 'agency');
    assert.deepEqual(promoted.membership.licenseNumbers, ['000123', 'L-125571']);
  }
  const renewed = planMembershipRefresh(
    promoted.action === 'upsert' ? promoted.membership : null,
    {
      jurisdiction: 'TX',
      licenseTypes: ['General Lines Agency'],
      licenseNumbers: ['000123', 'L-125571'],
      sourceTable: 'tdi_producers',
      sourceRecordId: 'row-1',
    }
  );
  assert.equal(renewed.action, 'keep');
  const changed = planMembershipRefresh(
    promoted.action === 'upsert' ? promoted.membership : null,
    {
      jurisdiction: 'TX',
      licenseTypes: ['Title Direct Operations'],
      licenseNumbers: ['000123'],
      sourceTable: 'tdi_producers',
      sourceRecordId: 'row-1',
    }
  );
  assert.equal(changed.action, 'upsert');
  if (changed.action === 'upsert') assert.equal(changed.membership.discoveryClass, 'excluded');
  assert.equal(
    planMembershipRefresh(
      promoted.action === 'upsert' ? promoted.membership : null,
      null
    ).action,
    'retire'
  );
  assert.equal(
    planMembershipRefresh(promoted.action === 'upsert' ? promoted.membership : null, {
      jurisdiction: 'TX',
      licenseTypes: ['General Lines Agency'],
      sourceTable: 'tdi_producers',
      sourceRecordId: 'row-1',
      verified: false,
    }).reason,
    'unverified'
  );
  assert.equal(
    planMembershipRefresh(promoted.action === 'upsert' ? promoted.membership : null, {
      jurisdiction: 'TX',
      licenseTypes: ['General Lines Agency'],
      sourceTable: 'tdi_producers',
      sourceRecordId: 'row-1',
      licenseStatus: 'expired',
    }).reason,
    'authoritative_inactive'
  );
  assert.equal(
    planMembershipRefresh(promoted.action === 'upsert' ? promoted.membership : null, {
      jurisdiction: 'FL',
      licenseTypes: ['AGENCY LICENSE'],
      sourceTable: 'dfs_producers',
      sourceRecordId: 'row-fl',
      licenseStatus: 'unknown',
    }).action,
    'upsert'
  );
  assert.equal(
    planMembershipRefresh(
      {
        jurisdiction: 'TX',
        discoveryClass: 'agency',
        policyVersion: DISCOVERY_POLICY_VERSION,
        sourceTable: 'manual_exception',
        sourceRecordId: OPERO_MENLO_PROVIDER_ID,
        licenseNumbers: [],
        classificationEvidence: 'class',
      },
      {
        jurisdiction: 'TX',
        licenseTypes: ['Title Direct Operations'],
        sourceTable: 'tdi_producers',
        sourceRecordId: 'row-1',
      }
    ).reason,
    'manual_exception'
  );
  assert.equal(membershipKeepsProfileIndexable([]), true);
  assert.equal(membershipKeepsProfileIndexable(null), true);
  assert.equal(
    membershipKeepsProfileIndexable([
      { discoveryClass: 'agency' },
      { discoveryClass: 'producer' },
    ]),
    true
  );
  assert.equal(
    membershipKeepsProfileIndexable([
      { discoveryClass: 'title' },
      { discoveryClass: 'excluded' },
    ]),
    true
  );
  assert.equal(
    membershipKeepsProfileIndexable([
      { discoveryClass: 'agency' },
      { discoveryClass: 'held' },
    ]),
    true
  );
  assert.equal(membershipKeepsProfileIndexable([{ discoveryClass: 'producer' }]), true);
  assert.equal(membershipKeepsProfileIndexable([{ discoveryClass: 'unresolved' }]), true);
  assert.equal(
    membershipKeepsProfileIndexable([{ discoveryClass: 'held' }, { discoveryClass: 'excluded' }]),
    false
  );
  const gate = readFileSync(
    resolve(process.cwd(), 'lib/national/classification/discovery-projection-gate.ts'),
    'utf8'
  );
  assert.match(gate, /INS_THUNDERSTORM_001A_DISCOVERY_PROJECTION/);
  assert.match(gate, /=== 'authorized'/);
  assert.equal(gate.includes('NEXT_PUBLIC'), false);
  const queries = readFileSync(resolve(process.cwd(), 'lib/providers/queries.ts'), 'utf8');
  assert.match(queries, /discoveryProjectionActive\(\)/);
  assert.match(queries, /applyConsumerDiscoveryLicenseFilter/);
  assert.equal(queries.includes('expressibleGeneralAgencyOrClause'), false);
  assert.equal(queries.includes('unstable_cache'), false);
  assert.match(queries, /provider_discovery_membership!inner/);
  assert.match(queries, /browseDiscoveryClass/);
  assert.match(queries, /!filters\.zip/);
  const hubs = readFileSync(resolve(process.cwd(), 'lib/dfs/providers-by-county.ts'), 'utf8');
  assert.match(hubs, /browseDiscoveryClass/);
  const countsCode = readFileSync(resolve(process.cwd(), 'lib/dfs/provider-head-count.ts'), 'utf8');
  assert.match(countsCode, /browseDiscoveryClass/);
  const reader = readFileSync(
    resolve(process.cwd(), 'lib/national/classification/discovery-projection-read.ts'),
    'utf8'
  );
  assert.match(reader, /counts_verified_at/);
  assert.match(reader, /access_granted_at/);
  assert.match(reader, /refresh_installed_at/);
  assert.match(reader, /final_verified_at/);
  assert.match(reader, /isProviderGrainHold/);
  const operated = applyApprovedManualMemberships(OPERO_MENLO_PROVIDER_ID, [
    {
      jurisdiction: 'CA',
      discoveryClass: 'excluded',
      classificationEvidence: 'class',
      sourceTable: 'tdi_producers',
      sourceRecordId: 'source-row',
    },
  ]);
  assert.equal(operated.find((row) => row.jurisdiction === 'TX')?.discoveryClass, 'agency');
  assert.equal(operated.find((row) => row.jurisdiction === 'VT')?.discoveryClass, 'producer');
  assert.equal(operated.find((row) => row.jurisdiction === 'CA')?.discoveryClass, 'excluded');
  assert.equal(isApprovedManualProvider(MENLO_TEST_PROVIDER_ID), false);
  const unchanged = applyApprovedManualMemberships(MENLO_TEST_PROVIDER_ID, operated);
  assert.equal(unchanged.find((row) => row.jurisdiction === 'CA')?.discoveryClass, 'excluded');
  assert.deepEqual(applyApprovedManualMemberships(BBS_INSURANCE_PROVIDER_ID, []), []);
  assert.deepEqual(applyApprovedManualMemberships(FIRST_WIN_INSURANCE_PROVIDER_ID, []), []);
  const heldManual = applyApprovedManualMemberships(BBS_INSURANCE_PROVIDER_ID, [
    {
      jurisdiction: 'FL',
      discoveryClass: 'agency',
      classificationEvidence: 'class',
      sourceTable: 'dfs_producers',
      sourceRecordId: 'row',
    },
  ]);
  assert.equal(heldManual[0]?.discoveryClass, 'held');
  assert.equal(heldManual[0]?.sourceTable, 'manual_exception');
});

check('draft SQL stays unexecuted and keeps the robots rollback compatible', () => {
  const draftDir = resolve(process.cwd(), 'supabase/drafts/ins-thunderstorm-001a-r5');
  const preflight = readFileSync(resolve(draftDir, '01-preflight.sql'), 'utf8');
  const ddl = readFileSync(resolve(draftDir, '02-ddl.sql'), 'utf8');
  const indexes = readFileSync(resolve(draftDir, '03-indexes.sql'), 'utf8');
  const verify = readFileSync(resolve(draftDir, '04-index-verify.sql'), 'utf8');
  const backfill = readFileSync(resolve(draftDir, '05-backfill.sql'), 'utf8');
  const counts = readFileSync(resolve(draftDir, '06-verify-counts.sql'), 'utf8');
  const rollback = readFileSync(resolve(draftDir, '07-rollback.sql'), 'utf8');
  const access = readFileSync(resolve(draftDir, '08-access-policy.sql'), 'utf8');
  const accessRollback = readFileSync(resolve(draftDir, '09-access-rollback.sql'), 'utf8');
  const refresh = readFileSync(resolve(draftDir, '10-refresh.sql'), 'utf8');
  const census = readFileSync(resolve(draftDir, '00-production-census.sql'), 'utf8');
  const finalVerify = readFileSync(resolve(draftDir, '11-final-verify.sql'), 'utf8');
  for (const file of [census, preflight, ddl, indexes, verify, backfill, counts, rollback, access, accessRollback, refresh, finalVerify]) {
    assert.match(file, /NOT APPLIED/);
    assert.match(file, /NOT AUTHORIZED/);
  }
  assert.match(preflight, /r5_discovery_class/);
  assert.match(preflight, /nv_provider_promotions/);
  assert.match(preflight, /c5f1e44f-8f30-4104-a49b-7ca721ad75ad/);
  assert.match(preflight, /approved_texas_membership/);
  assert.match(preflight, /lines_of_authority/);
  assert.match(preflight, /dfs_provider_promotions/);
  assert.match(preflight, /not an individual dfs_license_raw row/i);
  assert.equal(preflight.toLowerCase().includes('from public.dfs_license_raw'), false);
  assert.equal(preflight.toLowerCase().includes('join public.dfs_license_raw'), false);
  assert.equal(preflight.toLowerCase().includes('update public.providers'), false);
  assert.equal(/\b(insert|delete|alter)\b/i.test(preflight), false);
  assert.equal(census.toLowerCase().includes('r5_discovery_class'), false);
  assert.equal(/\b(insert|delete|alter)\b/i.test(census), false);
  assert.equal(/\bcreate\b/i.test(census), false);
  assert.match(census, /RESIDENT INSURANCE CONSULTANT/);
  assert.match(census, /VIATICAL/);
  assert.match(census, /LEGAL EXPENSE/);
  assert.match(census, /LIFE STLMNT/);
  assert.match(census, /TITLE DIRECT OPERATIONS/);
  assert.match(census, /NON-RESIDENT TITLE PLANT/);
  assert.match(census, /states_licensed/);
  assert.match(census, /58638/);
  assert.match(census, /815/);
  assert.match(census, /LIMITED PORTABLE ELECTRONICS/);
  assert.match(census, /LIMITED CROP/);
  assert.match(census, /2639/);
  assert.match(census, /36768/);
  assert.match(census, /unverified_promoted/);
  assert.match(ddl, /counts_verified_at/);
  assert.match(ddl, /access_granted_at/);
  assert.match(ddl, /refresh_installed_at/);
  assert.match(ddl, /final_verified_at/);
  assert.match(counts, /FULL OUTER JOIN/);
  assert.match(counts, /counts_verified_at/);
  assert.equal(backfill.toLowerCase().includes('counts_verified_at'), false);
  assert.equal(/\bmax\s*\(/i.test(backfill), false);
  assert.match(access, /access_granted_at = now\(\)/);
  assert.match(refresh, /refresh_installed_at = now\(\)/);
  assert.match(preflight, /58638/);
  assert.match(preflight, /41202/);
  assert.match(preflight, /16742/);
  assert.match(preflight, /4269/);
  assert.match(preflight, /120851/);
  assert.match(preflight, /f6aaca46-793c-416c-a23e-bfd6a38213c9/);
  assert.match(preflight, /83e94abe-2ce1-42b6-8455-ac88806ed514/);
  assert.match(ddl, /provider_discovery_membership/);
  assert.match(ddl, /RESIDENT INSURANCE CONSULTANT/);
  assert.match(ddl, /VIATICAL/);
  assert.match(ddl, /LEGAL EXPENSE/);
  assert.match(ddl, /search_path/);
  assert.match(preflight, /'NJ', 'NC', 'MA'/);
  assert.match(refresh, /unchanged/);
  assert.match(refresh, /r5_retire_provider_membership/);
  assert.match(counts, /verified IS DISTINCT FROM true/);
  assert.match(ddl, /lock_timeout/);
  assert.match(ddl, /ENABLE ROW LEVEL SECURITY/);
  assert.equal(ddl.toLowerCase().includes('grant select'), false);
  assert.match(indexes, /CREATE INDEX CONCURRENTLY/);
  assert.equal(/\bbegin\b/i.test(indexes), false);
  assert.match(verify, /indisvalid/);
  assert.match(verify, /DROP INDEX CONCURRENTLY/);
  assert.match(backfill, /LIMIT 2000/);
  assert.match(backfill, /ON CONFLICT/);
  assert.match(backfill, /r5_backfill_next_batch/);
  assert.match(backfill, /last_id > cursor_id/);
  assert.match(backfill, /c5f1e44f-8f30-4104-a49b-7ca721ad75ad/);
  assert.match(backfill, /dfs_producers/);
  assert.match(backfill, /r5_fold_license_numbers/);
  assert.match(
    access,
    /GRANT SELECT \(\s*provider_id,\s*jurisdiction,\s*discovery_class,\s*classification_evidence,\s*source_table,\s*policy_version\s*\) ON TABLE public\.provider_discovery_membership TO anon/
  );
  assert.equal(access.toLowerCase().includes('source_record_id'), false);
  assert.match(access, /FOR SELECT/);
  assert.equal(/\bgrant\s+(insert|update|delete|truncate)\b/i.test(access), false);
  assert.match(accessRollback, /DROP POLICY IF EXISTS provider_discovery_membership_read/);
  assert.match(accessRollback, /REVOKE SELECT ON TABLE public.provider_discovery_membership FROM anon/);
  assert.match(refresh, /kept_existing/);
  assert.match(refresh, /kept_manual/);
  assert.match(refresh, /manual_exception/);
  assert.match(refresh, /retired/);
  assert.match(refresh, /license_status/);
  assert.match(refresh, /r5_refresh_provider_verified/);
  assert.equal(/EXCEPTION WHEN OTHERS/i.test(refresh), false);
  assert.match(finalVerify, /final_verified_at/);
  assert.match(finalVerify, /refresh_installed_at IS NOT NULL/);
  assert.match(counts, /2639/);
  assert.match(counts, /36768/);
  assert.match(preflight, /2639/);
  assert.match(preflight, /36768/);
  const browse = readFileSync(resolve(process.cwd(), 'lib/directory/state-browse-cache.ts'), 'utf8');
  assert.match(browse, /STATE_DIRECTORY_CACHE_RELEASED = false/);
  assert.match(browse, /discoveryPolicyCacheSegment\(\)/);
  const sitemap = readFileSync(resolve(process.cwd(), 'app/sitemap.ts'), 'utf8');
  assert.match(sitemap, /const providers: MetadataRoute\.Sitemap = \[\]/);
  assert.equal(backfill.toLowerCase().includes('from public.dfs_license_raw'), false);
  assert.match(counts, /58638/);
  assert.match(counts, /120851/);
  assert.match(counts, /4044/);
  assert.match(counts, /44112/);
  assert.match(counts, /815/);
  assert.match(counts, /855/);
  assert.match(rollback, /lock_timeout/);
  assert.match(rollback, /DROP TABLE IF EXISTS public.provider_discovery_membership/);
  assert.match(rollback, /DROP TRIGGER IF EXISTS r5_refresh_provider_verified ON public.providers/);
  assert.match(rollback, /DROP FUNCTION IF EXISTS public.r5_refresh_provider_verified\(\)/);
  assert.equal(rollback.toLowerCase().includes('license_info'), false);
  assert.equal(rollback.toLowerCase().includes('update public.providers'), false);
});

if (errors.length) {
  console.error('INS-THUNDERSTORM-001A checks FAILED:');
  for (const error of errors) console.error(' ', error);
  process.exit(1);
}
console.log('INS-THUNDERSTORM-001A checks passed');
