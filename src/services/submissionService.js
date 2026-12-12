import apiService from 'src/services/apiService';

/**
 * The site submission review queue.
 *
 * Pending rows come from `pendingSites`; every other filter goes through
 * `allSubmissions` with `submission_status`. Places shared by travellers
 * ("Share a place") arrive in the same lists with a `community` block.
 */
export const listSubmissions = (status, search, page = 1) => {
  const endpoint = status === 'pending' ? 'pendingSites' : 'allSubmissions';
  const payload = { per_page: 15 };
  if (status && status !== 'pending') payload.submission_status = status;
  if (search) payload.search = search;
  return apiService('POST', `${endpoint}?page=${page}`, payload);
};

/** Makes a submission live. A community place pays its contributor and confirmers. */
export const approveSite = (id) => apiService('POST', 'approveSite', { id });

/** Rejects a submission; the reason is shown to the person who sent it. */
export const rejectSite = (id, reason) =>
  apiService('POST', 'rejectSite', { id, rejection_reason: reason });

/**
 * Folds a pending community place into another place it duplicates.
 * The source is rejected as "Duplicate of …"; if the target is also pending,
 * its contributor and confirmers become the target's confirmers.
 */
export const mergeSite = (siteId, intoSiteId) =>
  apiService('POST', 'mergeSite', { site_id: siteId, into_site_id: intoSiteId });
