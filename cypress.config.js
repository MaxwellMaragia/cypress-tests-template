const { defineConfig } = require('cypress');
const tenants = require('./tenants.json');

// Mirrors playwright.config.ts and post-cell-summary.mjs resolution order:
// the <SLUG>_BASE_URL env override wins, else tenants.json. All three must
// agree or Slack reports a different URL than the one under test.
function resolveBaseUrl(tenant) {
  // `||` not `??`: an unset repo variable arrives as an EMPTY STRING, which
  // `??` would accept, leaving baseUrl blank. Matches post-cell-summary.mjs.
  // Hyphenated slugs map '-' to '_' (GitHub variable names cannot contain
  // '-'): crm-base -> CRM_BASE_BASE_URL. Must match post-cell-summary.mjs
  // and the SLUG line in on-demand-tests.yml.
  return process.env[`${tenant.toUpperCase().replace(/-/g, '_')}_BASE_URL`] || tenants[tenant];
}

// Viewport is resolved HERE, from an env var, and deliberately not from
// `--config viewportWidth=…` on the CLI: values in the e2e block below beat
// --config, so a CLI flag is silently ignored. The env var is the only
// reliable route, which is why the workflows set VIEWPORT rather than passing
// flags.
//
// desktop 1366x768 and mobile 414x896 are migration fidelity, not taste:
// 1366x768 is what the TestLedger desktop plans actually ran with, and 414x896 is
// the portrait viewport of the mobile plans (per plans.json). Those two must
// never drift. The rest were added later for suites with no TestLedger ancestor,
// from Cypress's own cy.viewport() presets (ipad-2/ipad-mini is 768x1024) and
// the commodity 1920x1080 panel. Leaving the viewport unset would silently use
// Cypress's 1000x660 default, which matches none of them.
//
// Each key is also the viewport segment of a cell name,
// <suite>-<viewport>-<tenant> — so `ipad-landscape` is a legal segment and
// anything matching on these names must try it BEFORE `ipad`, or it matches
// the prefix and strands `-landscape`.
const VIEWPORTS = {
  desktop: { width: 1366, height: 768 },
  wide: { width: 1920, height: 1080 },
  ipad: { width: 768, height: 1024 },
  'ipad-landscape': { width: 1024, height: 768 },
  mobile: { width: 414, height: 896 },
};

// Unset falls back to desktop so `cypress open` works with no env set. CI must
// never lean on that default: workflow-invariants.test.mjs fails any
// suite-running workflow that omits VIEWPORT.
//
// An UNKNOWN value throws rather than falling back, which the boolean this
// replaced could not do: MOBILE_VIEWPORT="yes" or "True" was !== 'true' and so
// ran desktop in silence, turning a one-character typo into a full green run at
// the wrong viewport. Same reasoning as the unknown-tenant throw below.
// Object.hasOwn, not a truthy lookup: `VIEWPORTS['toString']` inherits a
// function from Object.prototype, so a plain `!VIEWPORTS[name]` check accepts
// `toString`, `constructor` and `__proto__` and then resolves to width/height
// undefined — a run at Cypress's own default with no error at all. Matches the
// own-key check in scripts/generate-failed-rerun.mjs.
const VIEWPORT_NAME = process.env.VIEWPORT || 'desktop';
if (!Object.hasOwn(VIEWPORTS, VIEWPORT_NAME)) {
  throw new Error(
    `Unknown VIEWPORT "${VIEWPORT_NAME}". Valid values: ${Object.keys(VIEWPORTS).join(', ')}`,
  );
}
const VIEWPORT = VIEWPORTS[VIEWPORT_NAME];

module.exports = defineConfig({
  e2e: {
    specPattern: 'cypress/e2e/**/*.cy.js',
    supportFile: 'cypress/support/e2e.js',
    viewportWidth: VIEWPORT.width,
    viewportHeight: VIEWPORT.height,
    // One retry differentiates flake from a real bug; more just burns CI time.
    retries: { runMode: 1, openMode: 0 },
    video: false,
    screenshotOnRunFailure: true,
    reporter: 'cypress-multi-reporters',
    reporterOptions: { configFile: 'reporter-config.json' },
    setupNodeEvents(on, config) {
      // Cypress has no equivalent of Playwright projects, so the tenant is a
      // run-time argument. Fail loudly on a missing or unknown slug: without
      // this the whole cell would run against an undefined baseUrl and report
      // a wall of cryptic failures instead of one clear config error.
      const tenant = config.env.tenant;
      const valid = Object.keys(tenants).join(', ');
      if (!tenant) {
        throw new Error(`Missing --env tenant=<slug>. Valid slugs: ${valid}`);
      }
      if (!tenants[tenant]) {
        throw new Error(`Unknown tenant "${tenant}". Valid slugs: ${valid}`);
      }

      config.baseUrl = resolveBaseUrl(tenant);

      // setupNodeEvents must return the mutated config or baseUrl is ignored.
      return config;
    },
  },
});
