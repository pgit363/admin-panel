// Run with `npm test` (node --test). No test framework: node's own runner.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { applyReview, canApprove, canMerge, pageInRange } from './submissionState.js'

// Two shared places at the same bus stop, each listing the other as nearby,
// and a vendor's business that lists neither.
const queue = () => [
  {
    id: 1,
    name: 'Raut Wadi bus stop',
    submission_status: 'pending',
    community: {
      merged_into: null,
      nearby: [
        { id: 2, name: 'Raut Wadi stop', distance_m: 12, status: 'pending' },
        { id: 7, name: 'Raut Wadi school', distance_m: 80, status: 'approved' },
      ],
    },
  },
  {
    id: 2,
    name: 'Raut Wadi stop',
    submission_status: 'pending',
    community: {
      merged_into: null,
      nearby: [{ id: 1, name: 'Raut Wadi bus stop', distance_m: 12, status: 'pending' }],
    },
  },
  { id: 3, name: 'Sea View Homestay', submission_status: 'pending', is_primary: false },
]

describe('canApprove', () => {
  test('offers Approve on pending and on rejected submissions', () => {
    assert.equal(canApprove({ submission_status: 'pending' }), true)
    assert.equal(canApprove({ submission_status: 'rejected' }), true)
    assert.equal(
      canApprove({ submission_status: 'pending', community: { merged_into: null } }),
      true,
    )
  })

  test('not on an approved submission', () => {
    assert.equal(canApprove({ submission_status: 'approved' }), false)
  })

  test('not on a place merged into another as its duplicate', () => {
    const merged = {
      submission_status: 'rejected',
      rejection_reason: 'Duplicate of Raut Wadi stop',
      community: { merged_into: 2 },
    }
    assert.equal(canApprove(merged), false)
  })
})

describe('canMerge', () => {
  test('only a pending community place that is not merged already', () => {
    assert.equal(canMerge({ submission_status: 'pending', community: { merged_into: null } }), true)
    assert.equal(canMerge({ submission_status: 'pending', community: { merged_into: 2 } }), false)
    assert.equal(canMerge({ submission_status: 'rejected', community: { merged_into: 2 } }), false)
    assert.equal(
      canMerge({ submission_status: 'approved', community: { merged_into: null } }),
      false,
    )
    assert.equal(canMerge({ submission_status: 'pending' }), false)
  })
})

describe('applyReview', () => {
  test('approving a place updates its own card and every card that lists it nearby', () => {
    const next = applyReview(queue(), 1, 'approved')

    assert.equal(next[0].submission_status, 'approved')
    // B's Nearby row for A no longer says pending, so the merge dialog
    // describes a merge into a live place: nobody paid, nothing moves.
    assert.deepEqual(next[1].community.nearby, [
      { id: 1, name: 'Raut Wadi bus stop', distance_m: 12, status: 'approved' },
    ])
    assert.equal(canMerge(next[0]), false)
    assert.equal(canMerge(next[1]), true)
  })

  test('rejecting a place takes it off every Nearby list, as the server does', () => {
    const next = applyReview(queue(), 2, 'rejected', { rejection_reason: 'Blurry photos' })

    assert.equal(next[1].submission_status, 'rejected')
    assert.equal(next[1].rejection_reason, 'Blurry photos')
    // A's card can no longer offer "Merge into this" on the rejected place.
    assert.deepEqual(
      next[0].community.nearby.map((n) => n.id),
      [7],
    )
  })

  test('applies the patch only to the reviewed row', () => {
    const next = applyReview(queue(), 3, 'approved', { is_primary: true, rejection_reason: null })

    assert.equal(next[2].submission_status, 'approved')
    assert.equal(next[2].is_primary, true)
    assert.equal(next[0].is_primary, undefined)
    assert.equal(next[0].submission_status, 'pending')
  })

  test('leaves rows that do not mention the reviewed place untouched', () => {
    const before = queue()
    const next = applyReview(before, 3, 'approved')

    assert.equal(next[0], before[0])
    assert.equal(next[1], before[1])
  })

  test('does not change the list it was given', () => {
    const before = queue()
    applyReview(before, 2, 'rejected')

    assert.equal(before[1].submission_status, 'pending')
    assert.equal(before[0].community.nearby.length, 2)
  })

  test('matches ids sent as strings', () => {
    const next = applyReview(queue(), '1', 'approved')

    assert.equal(next[0].submission_status, 'approved')
    assert.equal(next[1].community.nearby[0].status, 'approved')
  })
})

describe('pageInRange', () => {
  test('steps back from an empty page past the end to the last page', () => {
    // Page 3 of 3 held one pending place; merging it away leaves two pages.
    assert.equal(pageInRange(3, 0, 2), 2)
    // Everything is gone: Laravel reports last_page 1 for an empty list.
    assert.equal(pageInRange(3, 0, 1), 1)
  })

  test('steps back one page when the response gives no last page', () => {
    assert.equal(pageInRange(3, 0, undefined), 2)
    assert.equal(pageInRange(3, 0, null), 2)
  })

  test('keeps the page when it has rows, is the first, or is the last one', () => {
    assert.equal(pageInRange(3, 4, 3), 3)
    assert.equal(pageInRange(1, 0, 1), 1)
    assert.equal(pageInRange(2, 0, 2), 2)
  })
})
