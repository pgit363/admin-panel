// Rules of the submissions review queue that need no React, kept apart so
// `npm test` (node --test) can check them. Nothing here may import through
// the `src/` alias: node resolves only relative paths.

const sameId = (a, b) => Number(a) === Number(b)

/**
 * Whether Approve is offered on a card.
 *
 * Not on an approved row, and not on a place that was merged into another as
 * its duplicate. A merged place is `rejected`, so it would otherwise show
 * Approve next to its "Merged into #…" badge, and approving it would put the
 * same place live twice and pay its sharer for adding it as well as for
 * confirming the place it was merged into.
 */
export const canApprove = (site) =>
  site.submission_status !== 'approved' && !site.community?.merged_into

/** Whether "Merge into this" is offered: only on a pending community place not merged already. */
export const canMerge = (site) =>
  Boolean(site.community) && site.submission_status === 'pending' && !site.community.merged_into

/**
 * The list after the admin approved or rejected one submission, without a reload.
 *
 * The reviewed row takes its new status, plus any `patch` fields the server
 * changed. Every community card that lists it under Nearby places is brought in
 * line with what the server now reports there: a nearby row carries the site's
 * submission_status, and rejected sites are not listed at all. Left stale, a
 * card keeps offering "Merge into this" on a place that was just rejected (the
 * server refuses it), and describes a merge into a place that was just approved
 * as moving photos and counting confirmers, when nobody is paid and nothing
 * moves.
 */
export const applyReview = (submissions, id, status, patch = {}) =>
  submissions.map((s) => {
    const row = sameId(s.id, id) ? { ...s, ...patch, submission_status: status } : s
    const nearby = row.community?.nearby
    if (!Array.isArray(nearby) || !nearby.some((n) => sameId(n.id, id))) return row
    return {
      ...row,
      community: {
        ...row.community,
        nearby:
          status === 'rejected'
            ? nearby.filter((n) => !sameId(n.id, id))
            : nearby.map((n) => (sameId(n.id, id) ? { ...n, status } : n)),
      },
    }
  })

/**
 * The page to show after a load, given how many rows it returned and the
 * paginator's `last_page`.
 *
 * Merging a duplicate away can take the only row off the last page of the
 * Pending filter. Reloading that page then finds nothing, and the view would
 * say "No submissions found." while earlier pages still hold work. An empty
 * page past the end steps back to the last page that exists, or one page back
 * when the response does not say how many there are. Any other load keeps its
 * page, so an empty list on page 1 (or an empty page that is the last one)
 * never loops.
 */
export const pageInRange = (page, rowCount, lastPage) => {
  if (rowCount > 0 || page <= 1) return page
  const last = Number(lastPage)
  if (!Number.isInteger(last) || last < 1) return page - 1
  return last < page ? last : page
}
