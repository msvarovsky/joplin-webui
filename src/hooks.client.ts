import type { HandleClientError } from '@sveltejs/kit/hooks';

// By default SvelteKit replaces an unexpected error with a generic "Internal Error" before the page
// sees it (a precaution for servers). This is a client-only app with nothing secret to protect, and
// the real message is what lets someone describe a problem, so pass it through.
export const handleError: HandleClientError = ({ kind, error }) => {
	if (kind === 'unknown' && error instanceof Error && error.message) return { message: error.message };
};
