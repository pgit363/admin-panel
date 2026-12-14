import React, { useEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import {
  CBadge,
  CButton,
  CCard,
  CCardBody,
  CCol,
  CFormSelect,
  CImage,
  CModal,
  CModalBody,
  CModalFooter,
  CModalHeader,
  CModalTitle,
  CFormInput,
  CFormLabel,
  CPagination,
  CPaginationItem,
  CRow,
  CSpinner,
  CForm,
  CTable,
  CTableBody,
  CTableDataCell,
  CTableHead,
  CTableHeaderCell,
  CTableRow,
} from '@coreui/react';
import CIcon from '@coreui/icons-react';
import { cilCheckCircle, cilExternalLink, cilLocationPin, cilPeople, cilUser, cilXCircle } from '@coreui/icons';
import { approveSite, listSubmissions, mergeSite, rejectSite } from 'src/services/submissionService';
import { awsUrl } from 'src/services/endpoints';
import AlertModal from 'src/components/AlertModal';
import { parseApiMessage } from 'src/utils/apiMessages';
import { applyReview, canApprove, canMerge, pageInRange } from './submissionState';

const selectStyle = { color: '#212631', backgroundColor: '#fff' };

const STATUS_COLORS = { pending: 'warning', approved: 'success', rejected: 'danger' };

// Nearby places may also be reported as "listed" (approved and live).
const NEARBY_COLORS = { ...STATUS_COLORS, listed: 'success' };

const isSet = (v) => v !== null && v !== undefined && v !== '';

const metres = (m) => (isSet(m) ? `${Math.round(Number(m))} m` : '—');

const mapsUrl = (lat, lng) => `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;

const ACCESS_LABELS = { public: 'Public place', private: 'Private property' };

/**
 * What a place shared by a traveller ("Share a place") adds to its card:
 * the photos, who confirmed it, and the places already close by, so a
 * duplicate can be merged into the one that exists.
 */
const CommunityDetails = ({ site, onPhoto, onMerge, disabled }) => {
  const c = site.community;
  const photos = Array.isArray(c.photos) ? c.photos : [];
  const confirmers = Array.isArray(c.confirmers) ? c.confirmers : [];
  const nearby = Array.isArray(c.nearby) ? c.nearby : [];
  const flagged = new Set((Array.isArray(c.possible_duplicates) ? c.possible_duplicates : []).map(Number));
  const confirmations = isSet(c.confirmations) ? Number(c.confirmations) : confirmers.length;
  // Only a pending community place can be merged away.
  const mergeable = canMerge(site);

  return (
    <div className="mt-3 pt-3 border-top">
      <CRow className="g-3">
        <CCol xs={12} md={5}>
          <div className="fw-semibold mb-1" style={{ fontSize: 13 }}>Photos ({photos.length})</div>
          {photos.length === 0 ? (
            <span className="text-body-secondary" style={{ fontSize: 12 }}>No photos.</span>
          ) : (
            <div className="d-flex flex-wrap gap-2">
              {photos.map((url, i) => (
                <button key={i} type="button" className="p-0 border-0 bg-transparent" title="Open photo"
                  onClick={() => onPhoto(awsUrl(url))}>
                  <CImage src={awsUrl(url)} alt={`${site.name} photo ${i + 1}`}
                    style={{ width: 72, height: 72, objectFit: 'cover', borderRadius: 6 }} />
                </button>
              ))}
            </div>
          )}

          <div className="fw-semibold mt-3 mb-1" style={{ fontSize: 13 }}>
            <CIcon icon={cilPeople} size="sm" className="me-1" />
            {confirmations} {confirmations === 1 ? 'confirmation' : 'confirmations'}
          </div>
          <span className="text-body-secondary" style={{ fontSize: 12 }}>
            {confirmers.length > 0
              ? `Confirmed by ${confirmers.map((u) => u.name || `User #${u.id}`).join(', ')}`
              : 'Nobody else has confirmed this place yet.'}
          </span>
        </CCol>

        <CCol xs={12} md={7}>
          <div className="fw-semibold mb-1" style={{ fontSize: 13 }}>Nearby places</div>
          {nearby.length === 0 ? (
            <span className="text-body-secondary" style={{ fontSize: 12 }}>No other places nearby.</span>
          ) : (
            <CTable small responsive align="middle" className="mb-0" style={{ fontSize: 13 }}>
              <CTableHead>
                <CTableRow>
                  <CTableHeaderCell>Place</CTableHeaderCell>
                  <CTableHeaderCell>Distance</CTableHeaderCell>
                  <CTableHeaderCell>Status</CTableHeaderCell>
                  {mergeable && <CTableHeaderCell />}
                </CTableRow>
              </CTableHead>
              <CTableBody>
                {nearby.map((n) => (
                  <CTableRow key={n.id}>
                    <CTableDataCell>
                      {n.name} <span className="text-body-secondary">#{n.id}</span>
                      {flagged.has(Number(n.id)) && (
                        <CBadge color="warning" shape="rounded-pill" className="ms-1">Possible duplicate</CBadge>
                      )}
                    </CTableDataCell>
                    <CTableDataCell>{metres(n.distance_m)}</CTableDataCell>
                    <CTableDataCell>
                      <CBadge color={NEARBY_COLORS[n.status] || 'secondary'} shape="rounded-pill">
                        {n.status || 'unknown'}
                      </CBadge>
                    </CTableDataCell>
                    {mergeable && (
                      <CTableDataCell className="text-end">
                        <CButton color="warning" variant="outline" size="sm"
                          disabled={disabled || n.status === 'rejected'} onClick={() => onMerge(site, n)}>
                          Merge into this
                        </CButton>
                      </CTableDataCell>
                    )}
                  </CTableRow>
                ))}
              </CTableBody>
            </CTable>
          )}
        </CCol>
      </CRow>
    </div>
  );
};

CommunityDetails.propTypes = {
  site: PropTypes.shape({
    id: PropTypes.oneOfType([PropTypes.number, PropTypes.string]),
    name: PropTypes.string,
    submission_status: PropTypes.string,
    // The `community` block pendingSites / allSubmissions add to shared places.
    community: PropTypes.object.isRequired,
  }).isRequired,
  onPhoto: PropTypes.func.isRequired,
  onMerge: PropTypes.func.isRequired,
  disabled: PropTypes.bool,
};

const Submissions = () => {
  const [submissions, setSubmissions] = useState([]);
  const [currentPage, setCurrentPage] = useState(1);
  const [links, setLinks] = useState([]);
  const [loading, setLoading] = useState(false);
  const [alert, setAlert] = useState(null);
  const [statusFilter, setStatusFilter] = useState('');
  const [searchText, setSearchText] = useState('');
  const [searchTrigger, setSearchTrigger] = useState(0);
  const activeStatus = useRef('');
  const activeSearch = useRef('');

  const [rejectModal, setRejectModal] = useState({ visible: false, id: null });
  const [rejectReason, setRejectReason] = useState('');
  const [actionLoading, setActionLoading] = useState(false);

  const [mergeModal, setMergeModal] = useState({ visible: false, site: null, target: null });
  const [photoPreview, setPhotoPreview] = useState(null);

  const showError = (msg) => setAlert({ type: 'danger', message: msg });
  const showSuccess = (msg) => setAlert({ type: 'success', message: msg });
  const clearAlert = () => setAlert(null);

  useEffect(() => {
    fetchSubmissions(currentPage);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentPage, searchTrigger]);

  const fetchSubmissions = async (page) => {
    setLoading(true);
    let steppedBack = false;
    try {
      const data = await listSubmissions(activeStatus.current, activeSearch.current, page);
      if (!data.success) { showError(parseApiMessage(data.message)); return; }
      const list = Array.isArray(data.data) ? data.data : (data.data.data || []);
      // A merge can empty the last page; show the last page that still exists instead.
      const inRange = pageInRange(page, list.length, Array.isArray(data.data) ? 1 : data.data.last_page);
      if (inRange !== page) {
        steppedBack = true;
        setCurrentPage(inRange); // the effect loads it; keep the spinner up until then
        return;
      }
      setSubmissions(list);
      setLinks(Array.isArray(data.data) ? [] : (data.data.links || []));
    } catch (err) {
      showError(err.message);
    } finally {
      if (!steppedBack) setLoading(false);
    }
  };

  const handleSearch = () => {
    activeStatus.current = statusFilter;
    activeSearch.current = searchText;
    if (currentPage === 1) setSearchTrigger((t) => t + 1);
    else setCurrentPage(1);
  };

  const handleClear = () => {
    setStatusFilter('');
    setSearchText('');
    activeStatus.current = '';
    activeSearch.current = '';
    if (currentPage === 1) setSearchTrigger((t) => t + 1);
    else setCurrentPage(1);
  };

  const handleApprove = async (id) => {
    setActionLoading(true);
    try {
      const data = await approveSite(id);
      if (!data.success) { showError(parseApiMessage(data.message)); return; }
      showSuccess(data.message || 'Site approved.');
      // approveSite auto-marks a vendor's first approved site as primary
      const patch = { rejection_reason: null, ...(isSet(data.data?.is_primary) ? { is_primary: data.data.is_primary } : {}) };
      // Other cards may list this place under Nearby places; their status follows too.
      setSubmissions((prev) => applyReview(prev, id, 'approved', patch));
    } catch (err) {
      showError(err.message);
    } finally {
      setActionLoading(false);
    }
  };

  const openRejectModal = (id) => {
    setRejectReason('');
    setRejectModal({ visible: true, id });
  };

  const handleReject = async () => {
    setActionLoading(true);
    try {
      const data = await rejectSite(rejectModal.id, rejectReason);
      if (!data.success) { showError(parseApiMessage(data.message)); return; }
      showSuccess(data.message || 'Site rejected.');
      // A rejected place also drops off every other card's Nearby places, as it does on the server.
      setSubmissions((prev) => applyReview(prev, rejectModal.id, 'rejected', { rejection_reason: rejectReason.trim() }));
      setRejectModal({ visible: false, id: null });
    } catch (err) {
      showError(err.message);
    } finally {
      setActionLoading(false);
    }
  };

  const openMergeModal = (site, target) => setMergeModal({ visible: true, site, target });
  const closeMergeModal = () => setMergeModal({ visible: false, site: null, target: null });

  const handleMerge = async () => {
    setActionLoading(true);
    try {
      const data = await mergeSite(mergeModal.site.id, mergeModal.target.id);
      if (!data.success) { showError(parseApiMessage(data.message)); return; }
      showSuccess(data.message || 'Place merged as a duplicate.');
      closeMergeModal();
      // The target may have gained confirmers and photos, so reload rather than patch.
      fetchSubmissions(currentPage);
    } catch (err) {
      showError(err.message);
    } finally {
      setActionLoading(false);
    }
  };

  const handlePaginationClick = (label) => {
    const clean = label.replace('&laquo;', '').replace('&raquo;', '').trim();
    if (clean === 'Previous') setCurrentPage((p) => Math.max(p - 1, 1));
    else if (clean === 'Next') setCurrentPage((p) => p + 1);
    else setCurrentPage(parseInt(clean));
  };

  return (
    <CRow>
      <CCol xs={12}>
        {/* Filters */}
        <CCard className="mb-3">
          <CCardBody>
            <CForm className="row g-3 align-items-end" onSubmit={(e) => { e.preventDefault(); handleSearch(); }}>
              <CCol md={4}>
                <CFormLabel>Search</CFormLabel>
                <CFormInput placeholder="Search by name..." value={searchText} onChange={(e) => setSearchText(e.target.value)} />
              </CCol>
              <CCol md={3}>
                <CFormLabel>Status</CFormLabel>
                <CFormSelect value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} style={selectStyle}>
                  <option value="" style={selectStyle}>All Submissions</option>
                  <option value="pending" style={selectStyle}>Pending</option>
                  <option value="approved" style={selectStyle}>Approved</option>
                  <option value="rejected" style={selectStyle}>Rejected</option>
                </CFormSelect>
              </CCol>
              <CCol md="auto">
                <CButton color="primary" type="submit">Search</CButton>
              </CCol>
              <CCol md="auto">
                <CButton color="secondary" onClick={handleClear}>Clear</CButton>
              </CCol>
            </CForm>
          </CCardBody>
        </CCard>

        {loading ? (
          <div className="text-center py-5"><CSpinner color="primary" /></div>
        ) : submissions.length === 0 ? (
          <CCard><CCardBody className="text-center text-body-secondary py-5">No submissions found.</CCardBody></CCard>
        ) : (
          submissions.map((s) => (
            <CCard key={s.id} className="mb-3">
              <CCardBody>
                <CRow className="g-3 align-items-center">
                  <CCol xs={12} md={7}>
                    <div className="d-flex align-items-center gap-2 mb-1 flex-wrap">
                      <strong style={{ fontSize: 16 }}>{s.name}</strong>
                      <CBadge color={STATUS_COLORS[s.submission_status] || 'secondary'} shape="rounded-pill">
                        {s.submission_status || 'unknown'}
                      </CBadge>
                      {s.community && (
                        <CBadge color="primary" shape="rounded-pill">Community</CBadge>
                      )}
                      {s.community && ACCESS_LABELS[s.community.access] && (
                        <CBadge color={s.community.access === 'private' ? 'dark' : 'secondary'} shape="rounded-pill">
                          {ACCESS_LABELS[s.community.access]}
                        </CBadge>
                      )}
                      {s.community?.merged_into && (
                        <CBadge color="secondary" shape="rounded-pill">Merged into #{s.community.merged_into}</CBadge>
                      )}
                      {s.is_primary && (
                        <CBadge color="primary" shape="rounded-pill">Primary</CBadge>
                      )}
                      {s.meta_data?.resubmission && (
                        <CBadge color="warning" shape="rounded-pill">Resubmitted</CBadge>
                      )}
                      {s.categories?.map((c) => (
                        <CBadge key={c.id} color="info" shape="rounded-pill">{c.name}</CBadge>
                      ))}
                    </div>
                    {s.description && (
                      <p className="mb-1 text-body-secondary" style={{ fontSize: 13 }}>{s.description}</p>
                    )}
                    <div className="d-flex flex-wrap gap-3" style={{ fontSize: 12, color: 'var(--cui-secondary-color)' }}>
                      {s.user && (
                        <span><CIcon icon={cilUser} size="sm" className="me-1" />{s.user.name} ({s.user.email})</span>
                      )}
                      {s.community?.submitted_by && (
                        <span>
                          <CIcon icon={cilUser} size="sm" className="me-1" />
                          Shared by {s.community.submitted_by.name || `User #${s.community.submitted_by.id}`}
                        </span>
                      )}
                      {(s.latitude || s.longitude) && (
                        <span><CIcon icon={cilLocationPin} size="sm" className="me-1" />{s.latitude}, {s.longitude}</span>
                      )}
                      {s.community && isSet(s.community.accuracy_m) && (
                        <span>GPS accuracy ±{metres(s.community.accuracy_m)}</span>
                      )}
                      {s.community && s.latitude && s.longitude && (
                        <a href={mapsUrl(s.latitude, s.longitude)} target="_blank" rel="noopener noreferrer">
                          <CIcon icon={cilExternalLink} size="sm" className="me-1" />Open in Google Maps
                        </a>
                      )}
                      {s.created_at && (
                        <span>Submitted: {s.created_at?.slice(0, 10)}</span>
                      )}
                    </div>
                    {s.rejection_reason && (
                      <p className="mb-0 mt-1" style={{ fontSize: 12, color: 'var(--cui-danger)' }}>
                        Reason: {s.rejection_reason}
                      </p>
                    )}
                  </CCol>
                  <CCol xs={12} md={5} className="d-flex justify-content-end gap-2 flex-wrap">
                    {/* Not on a place merged into another: it would go live twice and pay its sharer twice. */}
                    {canApprove(s) && (
                      <CButton color="success" size="sm" onClick={() => handleApprove(s.id)} disabled={actionLoading}>
                        <CIcon icon={cilCheckCircle} className="me-1" />Approve
                      </CButton>
                    )}
                    {s.submission_status !== 'rejected' && (
                      <CButton color="danger" size="sm" onClick={() => openRejectModal(s.id)} disabled={actionLoading}>
                        <CIcon icon={cilXCircle} className="me-1" />Reject
                      </CButton>
                    )}
                  </CCol>
                </CRow>
                {s.community && (
                  <CommunityDetails site={s} onPhoto={setPhotoPreview} onMerge={openMergeModal} disabled={actionLoading} />
                )}
              </CCardBody>
            </CCard>
          ))
        )}

        {links.length > 0 && (
          <CPagination className="mt-2">
            {links.map((link, i) => (
              <CPaginationItem key={i} active={link.active} disabled={!link.url}
                onClick={() => link.url && handlePaginationClick(link.label)}>
                {link.label.replace('&laquo;', '').replace('&raquo;', '').trim()}
              </CPaginationItem>
            ))}
          </CPagination>
        )}
      </CCol>

      {/* Reject Modal */}
      <CModal visible={rejectModal.visible} onClose={() => setRejectModal({ visible: false, id: null })}>
        <CModalHeader><CModalTitle>Reject Submission</CModalTitle></CModalHeader>
        <CModalBody>
          <CFormLabel>Rejection Reason</CFormLabel>
          <CFormInput
            placeholder="Explain why this submission is being rejected..."
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
          />
        </CModalBody>
        <CModalFooter>
          <CButton color="secondary" onClick={() => setRejectModal({ visible: false, id: null })}>Cancel</CButton>
          <CButton color="danger" onClick={handleReject} disabled={actionLoading || !rejectReason.trim()}>
            {actionLoading ? <CSpinner size="sm" /> : 'Reject'}
          </CButton>
        </CModalFooter>
      </CModal>

      {/* Merge Modal */}
      <CModal visible={mergeModal.visible} onClose={closeMergeModal}>
        <CModalHeader><CModalTitle>Merge Duplicate Place</CModalTitle></CModalHeader>
        <CModalBody>
          {mergeModal.site && mergeModal.target && (
            <>
              <p>
                Merge <strong>{mergeModal.site.name}</strong> into <strong>{mergeModal.target.name}</strong>{' '}
                <span className="text-body-secondary">(#{mergeModal.target.id}, {metres(mergeModal.target.distance_m)} away)</span>?
              </p>
              <ul className="mb-0" style={{ fontSize: 13 }}>
                <li>{mergeModal.site.name} will be rejected as a duplicate of {mergeModal.target.name}.</li>
                {mergeModal.target.status === 'pending' ? (
                  <li>
                    If {mergeModal.target.name} is a shared place waiting for review, the person who shared{' '}
                    {mergeModal.site.name} and its confirmers count as confirming it, and the photos move there.
                  </li>
                ) : (
                  <li>{mergeModal.target.name} is already live, so nobody earns points for this duplicate.</li>
                )}
                <li>The person who shared {mergeModal.site.name} is notified.</li>
              </ul>
            </>
          )}
        </CModalBody>
        <CModalFooter>
          <CButton color="secondary" onClick={closeMergeModal}>Cancel</CButton>
          <CButton color="warning" onClick={handleMerge} disabled={actionLoading || !mergeModal.site || !mergeModal.target}>
            {actionLoading ? <CSpinner size="sm" /> : 'Merge'}
          </CButton>
        </CModalFooter>
      </CModal>

      {/* Photo preview */}
      <CModal visible={!!photoPreview} onClose={() => setPhotoPreview(null)} size="lg">
        <CModalHeader><CModalTitle>Photo</CModalTitle></CModalHeader>
        <CModalBody className="text-center">
          {photoPreview && (
            <CImage src={photoPreview} alt="Shared place" style={{ maxWidth: '100%', maxHeight: '70vh', objectFit: 'contain' }} />
          )}
        </CModalBody>
        <CModalFooter>
          {photoPreview && (
            <a className="btn btn-primary" href={photoPreview} target="_blank" rel="noopener noreferrer">Open in new tab</a>
          )}
          <CButton color="secondary" onClick={() => setPhotoPreview(null)}>Close</CButton>
        </CModalFooter>
      </CModal>

      <AlertModal alert={alert} onClose={clearAlert} />
    </CRow>
  );
};

export default Submissions;
