// The site-search index: every page, component, pattern, scenario and token,
// generated from the same model as the pages.
import { searchIndex } from '../lib/search.mjs';
import { site } from '../lib/site.mjs';

export function GET() {
  return new Response(JSON.stringify(searchIndex(site())), { headers: { 'Content-Type': 'application/json' } });
}
