import React from 'react';
import { createRoot } from 'react-dom/client';
import { MyInsuranceProvider, useMyInsurance } from '@/components/my-insurance/my-insurance-provider';
import { MyInsuranceDashboard } from '@/components/my-insurance/my-insurance-dashboard';
import { PrescriptionDrugBasket } from '@/components/tools/prescription-drug-basket';
import { ResearchWalletPanel } from '@/components/my-insurance/research-wallet-panel';
import { SaveProviderButton } from '@/components/my-insurance/save-provider-button';
import { SaveResearchSessionButton } from '@/components/my-insurance/save-research-session-button';
import { SaveCalculatorButton } from '@/components/my-insurance/save-calculator-button';
import { SaveResearchWalletButton } from '@/components/my-insurance/save-research-wallet-button';
import { Navbar } from '@/components/navbar';
import * as W from '@/lib/my-insurance/research-wallet';
import * as ST from '@/lib/my-insurance/storage';
globalThis.__W = W;
globalThis.__ST = ST;

function Grab() {
  globalThis.__mi = useMyInsurance();
  return null;
}

globalThis.__mount = (page, initial = null) => {
  const el = document.createElement('div');
  document.body.append(el);
  const r = createRoot(el);
  const pages = {
    dash: <MyInsuranceDashboard initial={initial} />,
    rx: <PrescriptionDrugBasket />,
    wallet: <ResearchWalletPanel />,
    save: <SaveProviderButton providerSlug="x-agency" providerName="X Agency" />,
    save2: <SaveProviderButton providerSlug="y-agency" providerName="Y Agency" />,
    nav: <Navbar />,
    sess: (
      <SaveResearchSessionButton
        session={{ title: 'My session', source: 'profile', resumeHref: '/r' }}
      />
    ),
    calc: (
      <SaveCalculatorButton
        calculatorId="aca_subsidy"
        title="Calc one"
        snapshot={{ inputs: { a: 1 }, outputs: { b: 2 }, summary: 's' }}
      />
    ),
    plan: (
      <SaveResearchWalletButton
        mode="plan"
        plan={{
          planId: 'new-plan',
          planYear: 2026,
          name: 'New plan',
          issuerName: 'Issuer',
          xrayPath: '/x',
          source: 'plan_explorer',
        }}
      />
    ),
    wbtn: (
      <SaveResearchWalletButton
        mode="plan"
        plan={{
          planId: 'NP',
          planYear: 2026,
          name: 'NewPlan',
          issuerName: 'Issuer',
          xrayPath: '/x',
          source: 'x',
        }}
      />
    ),
    wsess: (
      <SaveResearchWalletButton
        mode="session"
        zip="33101"
        doctors={[{ npi: '4444444444', name: 'SessDoc' }]}
        drugs={[]}
      />
    ),
  };
  r.render(
    <MyInsuranceProvider>
      <Grab />
      {pages[page]}
    </MyInsuranceProvider>,
  );
  return {
    el,
    unmount() {
      r.unmount();
      el.remove();
    },
  };
};
