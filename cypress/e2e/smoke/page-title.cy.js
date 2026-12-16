// Deliberately tenant-asymmetric: this exact title belongs to example.com
// (tenant bm), so smoke-bm passes and smoke-brk (httpbin.org) fails. That is intentional — the failing
// cell is what exercises the failed-rerun generation path end to end.
const EXPECTED_TITLE = 'Example Domain';

describe('home page title', () => {
  it('matches the expected value', () => {
    cy.visit('/');
    cy.title().should('eq', EXPECTED_TITLE);
  });
});
