// Deliberately tenant-asymmetric: this exact title belongs to BrighterMonday,
// so smoke-bm passes and smoke-brk fails. That is intentional — the failing
// cell is what exercises the failed-rerun generation path end to end.
const EXPECTED_TITLE = 'Find the Right Job Vacancies in Kenya | BrighterMonday';

describe('home page title', () => {
  it('matches the expected value', () => {
    cy.visit('/');
    cy.title().should('eq', EXPECTED_TITLE);
  });
});
