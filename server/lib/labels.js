// Landing-page status labels, exactly as the original's /api/config returns them.
export const LP_LABELS = {
  pending: 'checking page', ok: 'page read', no_url: 'no link', not_a_web_page: 'not a web page', blocked: 'page blocked',
  too_little_text: 'no readable text', error: "didn't load", catalog: 'catalog ad', analysis_error: 'analysis error',
  timeout: 'page too slow to load', stopped: 'stopped before the page loaded', interrupted: 'app closed before the page loaded',
};
