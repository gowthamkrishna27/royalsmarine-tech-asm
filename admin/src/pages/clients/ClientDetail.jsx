import { useState, useEffect } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../context/AuthContext';
import { clientApi, visitApi } from '../../services/api';
import { PageSpinner } from '../../components/common/Spinner';
import Badge from '../../components/common/Badge';
import Modal from '../../components/common/Modal';
import Pagination from '../../components/common/Pagination';
import { useViewportPageSize } from '../../hooks/useViewportPageSize';
import { CLIENT_TYPES } from '../../constants';
import { PhoneIcon, EnvelopeIcon, MapPinIcon, PencilIcon, NoSymbolIcon, TrashIcon } from '@heroicons/react/24/outline';
import toast from 'react-hot-toast';

const CLIENT_TYPE_COLOR = { existing_client: 'green', new_prospect: 'blue', retailer: 'orange', corporate: 'purple', distributor: 'indigo', government: 'yellow', other: 'gray' };

function InfoRow({ label, value }) {
  if (value === null || value === undefined || value === '') return null;
  return (
    <div className="group hover-pop-row flex flex-col sm:flex-row sm:items-start gap-1 py-2 px-2.5 -mx-2.5 rounded-lg border-b border-gray-50 last:border-0">
      <span className="text-xs font-medium text-gray-500 group-hover:text-blue-600 w-36 flex-shrink-0 transition-colors duration-150">{label}</span>
      <span className="text-sm text-gray-900 font-medium">{value}</span>
    </div>
  );
}

export default function ClientDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { user } = useAuth();
  const isExec = user?.role === 'sales_executive';
  const isAdmin = ['super_admin', 'admin'].includes(user?.role);

  const { data: profile, isLoading } = useQuery({
    queryKey: ['client-profile', id],
    queryFn: () => clientApi.profile(id).then(r => r.data.data),
  });
  const { data: visits } = useQuery({
    queryKey: ['client-visits', id],
    queryFn: () => visitApi.list({ client_id: id, limit: 5 }).then(r => r.data.data),
  });

  const [closeModal, setCloseModal] = useState(false);
  const [closeReason, setCloseReason] = useState('');
  const [reactivateModal, setReactivateModal] = useState(false);
  const [selectedTank, setSelectedTank] = useState(null);
  const tankLimit = useViewportPageSize({ headerOffset: 470, rowHeight: 41, mobileHeaderOffset: 500, mobileRowHeight: 68, min: 4, max: 12 });
  const [tankPage, setTankPage] = useState(1);

  useEffect(() => {
    setTankPage(1);
  }, [tankLimit, id]);

  const deleteFarmer = useMutation({
    mutationFn: () => clientApi.delete(id),
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['clients'] }),
        qc.invalidateQueries({ queryKey: ['clients-list'] }),
        qc.invalidateQueries({ queryKey: ['harvested-tanks'] }),
        qc.invalidateQueries({ queryKey: ['fcr-tanks'] }),
        qc.invalidateQueries({ queryKey: ['seed-tanks'] }),
        qc.invalidateQueries({ queryKey: ['visits'] }),
      ]);
      toast.success('Farmer profile deleted successfully');
      navigate('/clients');
    },
    onError: (err) => {
      toast.error(err?.response?.data?.message || 'Failed to delete farmer profile');
    },
  });

  const handleDeleteFarmer = () => {
    const name = profile?.company_name || 'this farmer';
    if (!window.confirm(`Are you sure you want to delete "${name}"? This will also remove their tanks and visits.`)) return;
    deleteFarmer.mutate();
  };

  const closeFarmer = useMutation({
    mutationFn: (reason) => clientApi.update(id, { status: 'forcely_closed', close_reason: reason }),
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['client-profile', id] }),
        qc.invalidateQueries({ queryKey: ['client', id] }),
        qc.invalidateQueries({ queryKey: ['clients'] }),
        qc.invalidateQueries({ queryKey: ['clients-list'] }),
      ]);
      setCloseModal(false);
      setCloseReason('');
      toast.success('Farmer marked as closed');
    },
    onError: (err) => toast.error(err.response?.data?.message || 'Failed to close farmer'),
  });

  const reactivateFarmer = useMutation({
    mutationFn: () => clientApi.update(id, { status: 'active' }),
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['client-profile', id] }),
        qc.invalidateQueries({ queryKey: ['client', id] }),
        qc.invalidateQueries({ queryKey: ['clients'] }),
        qc.invalidateQueries({ queryKey: ['clients-list'] }),
      ]);
      setReactivateModal(false);
      toast.success('Farmer reactivated');
    },
    onError: (err) => toast.error(err.response?.data?.message || 'Failed to reactivate farmer'),
  });

  const handleCloseFarmer = () => {
    setCloseReason('');
    setCloseModal(true);
  };

  const submitCloseFarmer = () => {
    const reason = closeReason.trim();
    if (!reason) {
      toast.error('Please enter a reason for closing');
      return;
    }
    closeFarmer.mutate(reason);
  };

  if (isLoading) return <PageSpinner />;
  if (!profile) return <div className="text-center py-16 text-gray-500">Farmer not found</div>;

  const c = profile;
  const allPonds = c.ponds || [];
  const tankTotalPages = Math.max(1, Math.ceil(allPonds.length / tankLimit));
  const safeTankPage = Math.min(tankPage, tankTotalPages);
  const visiblePonds = allPonds.slice((safeTankPage - 1) * tankLimit, safeTankPage * tankLimit);
  const tankMeta = allPonds.length > tankLimit ? {
    page: safeTankPage,
    limit: tankLimit,
    total: allPonds.length,
    totalPages: tankTotalPages,
    hasPrev: safeTankPage > 1,
    hasNext: safeTankPage < tankTotalPages,
  } : null;

  return (
    <div className="space-y-6 fade-in">
      {/* Header */}
      <div className="page-header">
        <div>
          <div className="flex items-center gap-3 mb-1">
            <h1 className="page-title">{c.company_name}</h1>
            <Badge color={CLIENT_TYPE_COLOR[c.client_type] || 'gray'}>
              {CLIENT_TYPES.find(t => t.value === c.client_type)?.label || 'Farmer'}
            </Badge>
            <Badge color={c.status === 'active' ? 'green' : c.status === 'inactive' ? 'red' : 'amber'}>
              {c.status === 'forcely_closed' ? 'Forcely Closed' : c.status}
            </Badge>
          </div>
          <p className="text-sm text-gray-500">
            {[c.village, c.area, c.city].filter(Boolean).join(' · ') || 'Aquaculture Farmer'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {!['forcely_closed', 'forced_closed', 'closed'].includes(c.status) && (
            <button
              type="button"
              onClick={handleCloseFarmer}
              disabled={closeFarmer.isPending}
              className="btn-secondary btn-sm text-amber-700 border-amber-200 hover:bg-amber-50"
            >
              <NoSymbolIcon className="w-4 h-4" /> {closeFarmer.isPending ? 'Closing...' : 'Close Farmer'}
            </button>
          )}
          {['super_admin', 'admin'].includes(user?.role) && ['forcely_closed', 'forced_closed', 'closed'].includes(c.status) && (
            <button
              type="button"
              onClick={() => setReactivateModal(true)}
              disabled={reactivateFarmer.isPending}
              className="btn-secondary btn-sm text-green-700 border-green-200 hover:bg-green-50"
            >
              {reactivateFarmer.isPending ? 'Activating...' : 'Move to Active'}
            </button>
          )}
          <Link to={`/clients/${id}/edit`} className="btn-secondary btn-sm">
            <PencilIcon className="w-4 h-4" /> Edit Farmer
          </Link>
          {isAdmin && (
            <button
              type="button"
              onClick={handleDeleteFarmer}
              disabled={deleteFarmer.isPending}
              className="btn-secondary btn-sm text-red-600 border-red-200 hover:bg-red-50"
            >
              <TrashIcon className="w-4 h-4" /> {deleteFarmer.isPending ? 'Deleting...' : 'Delete Farmer'}
            </button>
          )}
        </div>
      </div>

      {/* Stats row */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="card hover-pop-card p-4 text-center">
          <p className="text-2xl font-bold text-gray-900">
            {c.farm_extent_acres ? `${c.farm_extent_acres}` : (c.stats?.total_acres || '-')}
          </p>
          <p className="text-xs text-gray-500 mt-1">Farm Extent (Acres)</p>
        </div>
        <div className="card hover-pop-card p-4 text-center">
          <p className="text-2xl font-bold text-gray-900">
            {c.number_of_tanks || (c.ponds?.length || 0)}
          </p>
          <p className="text-xs text-gray-500 mt-1">Number of Tanks</p>
        </div>
        <div className="card hover-pop-card p-4 text-center">
          <p className="text-2xl font-bold text-gray-900">{c.stats?.visit_count || 0}</p>
          <p className="text-xs text-gray-500 mt-1">Total Visits</p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left Column: Basic Information */}
        <div className="card lg:col-span-1">
          <div className="card-header">
            <h3 className="font-semibold text-gray-900">Basic Information</h3>
          </div>
          <div className="card-body">
            <InfoRow label="Farmer Name" value={c.company_name} />
            {c.mobile && (
              <div className="flex items-center gap-2 py-2 border-b border-gray-50">
                <PhoneIcon className="w-4 h-4 text-gray-400" />
                <a href={`tel:${c.mobile}`} className="text-sm text-blue-600 font-medium">{c.mobile}</a>
              </div>
            )}
            <InfoRow label="Area / Mandal" value={c.area} />
            <InfoRow label="Village" value={c.village} />
            {c.tank_locations && <InfoRow label="Tank Locations" value={c.tank_locations} />}
            <InfoRow label="Farm Extent" value={c.farm_extent_acres ? `${c.farm_extent_acres} Acres` : null} />
            <InfoRow label="Tanks" value={c.number_of_tanks ? `${c.number_of_tanks} Tanks` : null} />
            {c.dealer_name && <InfoRow label="Dealer Name" value={c.dealer_name} />}

            {c.alternate_mobile && <InfoRow label="Alt Phone" value={c.alternate_mobile} />}
            {c.contact_person && <InfoRow label="Contact Person" value={c.contact_person} />}
            {c.designation && <InfoRow label="Designation" value={c.designation} />}
            {c.water_source && <InfoRow label="Water Source" value={c.water_source} />}
            {c.email && (
              <div className="flex items-center gap-2 py-2 border-b border-gray-50">
                <EnvelopeIcon className="w-4 h-4 text-gray-400" />
                <a href={`mailto:${c.email}`} className="text-sm text-blue-600">{c.email}</a>
              </div>
            )}
            {c.city && <InfoRow label="City / District" value={c.city} />}
            {c.state && <InfoRow label="State" value={c.state} />}
            {c.pincode && <InfoRow label="Pincode" value={c.pincode} />}
            {c.address && (
              <div className="flex items-start gap-2 py-2 border-b border-gray-50">
                <MapPinIcon className="w-4 h-4 text-gray-400 mt-0.5" />
                <span className="text-sm text-gray-700">{c.address}</span>
              </div>
            )}
            {c.gps_address && <InfoRow label="GPS Address" value={c.gps_address} />}
            {c.latitude && c.longitude && (
              <div className="py-2 border-b border-gray-50">
                <span className="text-xs text-gray-500 block mb-0.5">Farm Location</span>
                <a
                  href={`https://www.google.com/maps?q=${c.latitude},${c.longitude}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs text-blue-600 hover:underline"
                >
                  GPS: {Number(c.latitude).toFixed(5)}, {Number(c.longitude).toFixed(5)} ↗
                </a>
              </div>
            )}
            <InfoRow label="Technical Executive" value={c.salesperson_name} />
            <InfoRow label="Area Sales Manager (ASM)" value={c.manager_name} />
            {c.close_reason && <InfoRow label="Close Reason" value={c.close_reason} />}
            {c.notes && (
              <div className="mt-3 p-3 bg-gray-50 rounded-lg text-xs text-gray-600">
                <strong>Notes:</strong> {c.notes}
              </div>
            )}
          </div>
        </div>

        {/* Right Column: Tanks & Recent Visits */}
        <div className="card lg:col-span-2 space-y-6">
          {/* Tank Information */}
          <div>
            <div className="card-header flex items-center justify-between">
              <div>
                <h3 className="font-semibold text-gray-900">Tank Information</h3>
                <p className="text-xs text-gray-500">{c.ponds?.length || 0} tanks listed</p>
              </div>
              <Link to={`/clients/${id}/edit`} className="text-xs text-blue-600 hover:underline">
                Manage Tanks
              </Link>
            </div>

            {!c.ponds || c.ponds.length === 0 ? (
              <p className="text-sm text-gray-400 text-center py-8">No tanks recorded yet</p>
            ) : (
              <>
                <div className="hidden sm:block table-container">
                  <table className="table">
                    <thead>
                      <tr>
                        <th className="py-2.5 px-3">Tank</th>
                        <th className="py-2.5 px-3">Location</th>
                        <th className="py-2.5 px-3">Extent</th>
                        <th className="py-2.5 px-3">DOC</th>
                        <th className="py-2.5 px-3">Dealer</th>
                        <th className="py-2.5 px-3">Tech Exec</th>
                        <th className="py-2.5 px-3">ASM</th>
                        <th className="py-2.5 px-3">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visiblePonds.map((p, idx) => {
                        const tankName = p.tank_number || p.pond_name || `Tank ${idx + 1}`;
                        const size = p.tank_size || p.area_acres;
                        const baseDoc = p.seed_date ? null : (p.doc ?? null);
                        const docDate = p.doc_date ? String(p.doc_date).slice(0, 10) : null;
                        const computedDoc = p.seed_date
                          ? Math.max(0, Math.floor((Date.now() - new Date(p.seed_date).getTime()) / 86400000))
                          : (baseDoc != null && docDate
                            ? Math.max(0, Number(baseDoc) + Math.max(0, Math.floor((Date.now() - new Date(docDate).getTime()) / 86400000)))
                            : baseDoc);
                        const docDisplay = (computedDoc != null && computedDoc !== '' && !Number.isNaN(Number(computedDoc))) ? `${Number(computedDoc)} d` : null;
                        const tankStatus = (p.has_final_harvest || p.status === 'harvested') ? 'harvested' : (p.status || 'active');
                        const statusLabel = tankStatus.charAt(0).toUpperCase() + tankStatus.slice(1);
                        const statusClass = tankStatus === 'active' ? 'text-gray-800' : tankStatus === 'harvested' ? 'text-amber-700' : 'text-gray-400';

                        return (
                          <tr
                            key={p.id || idx}
                            onClick={() => setSelectedTank({ ...p, _tankName: tankName, _docDisplay: docDisplay })}
                            className="group cursor-pointer"
                          >
                            <td className="py-2.5 px-3 font-medium text-gray-900 group-hover:text-blue-700 whitespace-nowrap">
                              {tankName}
                            </td>
                            <td className="py-2.5 px-3 text-xs text-gray-600 max-w-[140px] truncate" title={p.location || ''}>
                              {p.location || <span className="text-gray-300">—</span>}
                            </td>
                            <td className="py-2.5 px-3 text-xs text-gray-700 whitespace-nowrap">
                              {size ? (
                                <span>{size} <span className="text-[10px] text-gray-400">Ac</span></span>
                              ) : (
                                <span className="text-gray-300">—</span>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-xs text-gray-700 whitespace-nowrap">
                              {docDisplay || <span className="text-gray-300">—</span>}
                            </td>
                            <td className="py-2.5 px-3 text-xs text-gray-600 max-w-[140px] truncate" title={p.dealer_name || ''}>
                              {p.dealer_name || <span className="text-gray-300">—</span>}
                            </td>
                            <td className="py-2.5 px-3 text-xs text-gray-600 max-w-[130px] truncate" title={p.salesperson_name || ''}>
                              {p.salesperson_name || <span className="text-gray-300">—</span>}
                            </td>
                            <td className="py-2.5 px-3 text-xs text-gray-600 max-w-[130px] truncate" title={p.manager_name || ''}>
                              {p.manager_name || <span className="text-gray-300">—</span>}
                            </td>
                            <td className="py-2.5 px-3 text-xs font-medium whitespace-nowrap">
                              <span className={statusClass}>{statusLabel}</span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Rows */}
                <div className="sm:hidden divide-y divide-gray-100">
                  {visiblePonds.map((p, idx) => {
                    const tankName = p.tank_number || p.pond_name || `Tank ${idx + 1}`;
                    const size = p.tank_size || p.area_acres;
                    const baseDoc = p.seed_date ? null : (p.doc ?? null);
                    const docDate = p.doc_date ? String(p.doc_date).slice(0, 10) : null;
                    const computedDoc = p.seed_date
                      ? Math.max(0, Math.floor((Date.now() - new Date(p.seed_date).getTime()) / 86400000))
                      : (baseDoc != null && docDate
                        ? Math.max(0, Number(baseDoc) + Math.max(0, Math.floor((Date.now() - new Date(docDate).getTime()) / 86400000)))
                        : baseDoc);
                    const docDisplay = (computedDoc != null && computedDoc !== '' && !Number.isNaN(Number(computedDoc))) ? `${Number(computedDoc)} d` : null;
                    const tankStatus = (p.has_final_harvest || p.status === 'harvested') ? 'harvested' : (p.status || 'active');
                    const statusLabel = tankStatus.charAt(0).toUpperCase() + tankStatus.slice(1);
                    const statusClass = tankStatus === 'active' ? 'text-gray-700' : tankStatus === 'harvested' ? 'text-amber-700' : 'text-gray-400';
                    return (
                      <div
                        key={p.id || idx}
                        onClick={() => setSelectedTank({ ...p, _tankName: tankName, _docDisplay: docDisplay })}
                        className="group px-4 py-3 flex items-center justify-between gap-2 cursor-pointer"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-medium text-gray-900 group-hover:text-blue-700 truncate transition-colors duration-150">{tankName}</span>
                            {size && <span className="text-xs text-gray-500">{size} Ac</span>}
                          </div>
                          <p className="text-xs text-gray-500 mt-0.5 truncate">
                            {[p.location, p.dealer_name, p.salesperson_name, p.manager_name].filter(Boolean).join(' · ') || '—'}
                          </p>
                        </div>
                        <span className={`text-xs font-medium shrink-0 ${statusClass}`}>{statusLabel}</span>
                      </div>
                    );
                  })}
                </div>
                <Pagination meta={tankMeta} onPageChange={setTankPage} />
              </>
            )}
          </div>

          {/* Recent Visits */}
          <div>
            <div className="card-header border-t border-gray-100 flex items-center justify-between">
              <h3 className="font-semibold text-gray-900 flex items-center gap-2">
                Recent Visits
                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-blue-50 text-blue-700 border border-blue-200">
                  {c.stats?.visit_count || 0}
                </span>
              </h3>
              <Link to={`/visits?client_id=${id}`} className="text-xs text-blue-600 hover:underline">View all</Link>
            </div>
            <div className="divide-y divide-gray-50">
              {visits?.length === 0 && <p className="text-sm text-gray-400 text-center py-6">No visits yet</p>}
              {visits?.map(v => (
                <div key={v.id} className="group px-6 py-3 flex items-center justify-between">
                  <div>
                    <Link to={`/visits/${v.id}`} className="text-sm font-medium text-gray-800 hover:text-blue-600">
                      {v.meeting_type?.replace(/_/g, ' ') || 'Visit'}
                    </Link>
                    <p className="text-xs text-gray-500">
                      {v.visit_date} · {v.person_met || 'Farmer'}{v.tank_number ? ` · ${v.tank_number}` : ''}
                    </p>
                  </div>
                  <Link to={`/visits/${v.id}`} className="text-xs text-blue-600 hover:underline font-medium">
                    View
                  </Link>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      <Modal
        open={closeModal}
        onClose={() => !closeFarmer.isPending && setCloseModal(false)}
        title="Close Farmer"
        size="sm"
      >
        <div className="space-y-3">
          <p className="text-sm text-gray-600">
            Enter the reason for closing this farmer. They will be moved to <span className="font-medium text-gray-900">Forcely Closed Farmers</span>.
          </p>
          <div>
            <label className="label text-xs">Reason for closing <span className="text-red-500">*</span></label>
            <textarea
              value={closeReason}
              onChange={(e) => setCloseReason(e.target.value)}
              rows={3}
              className="input text-sm"
              placeholder="Enter reason..."
              autoFocus
            />
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" onClick={() => setCloseModal(false)} disabled={closeFarmer.isPending} className="btn-secondary btn-sm">
              Cancel
            </button>
            <button type="button" onClick={submitCloseFarmer} disabled={closeFarmer.isPending} className="btn-primary btn-sm bg-amber-600 hover:bg-amber-700 border-amber-600">
              {closeFarmer.isPending ? 'Closing...' : 'Confirm Close'}
            </button>
          </div>
        </div>
      </Modal>

      <Modal
        open={reactivateModal}
        onClose={() => !reactivateFarmer.isPending && setReactivateModal(false)}
        title="Move to Active"
        size="sm"
      >
        <div className="space-y-3">
          <p className="text-sm text-gray-600">
            Reactivate this farmer? They will be removed from <span className="font-medium text-gray-900">Forcely Closed Farmers</span> and marked active.
          </p>
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" onClick={() => setReactivateModal(false)} disabled={reactivateFarmer.isPending} className="btn-secondary btn-sm">
              Cancel
            </button>
            <button type="button" onClick={() => reactivateFarmer.mutate()} disabled={reactivateFarmer.isPending} className="btn-primary btn-sm">
              {reactivateFarmer.isPending ? 'Activating...' : 'Confirm'}
            </button>
          </div>
        </div>
      </Modal>

      <Modal
        open={Boolean(selectedTank)}
        onClose={() => setSelectedTank(null)}
        title={selectedTank?._tankName || selectedTank?.tank_number || selectedTank?.pond_name || 'Tank Details'}
        size="md"
      >
        {selectedTank && (
          <div className="space-y-3 text-sm">
            <div className="flex items-center justify-between border-b border-gray-100 pb-2">
              <div className="flex items-center gap-2 text-xs text-gray-600">
                {(selectedTank.tank_size || selectedTank.area_acres) && (
                  <span className="font-medium text-gray-900">{selectedTank.tank_size || selectedTank.area_acres} Acres</span>
                )}
                {selectedTank.salinity != null && selectedTank.salinity !== '' && (
                  <span>· {selectedTank.salinity} ppt</span>
                )}
                {selectedTank.location && <span>· {selectedTank.location}</span>}
              </div>
              <Badge color={selectedTank.status === 'active' ? 'green' : selectedTank.status === 'harvested' ? 'yellow' : 'gray'}>
                {selectedTank.status || 'Active'}
              </Badge>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-3 text-sm">
              {selectedTank.soil_type && (
                <div><span className="text-xs text-gray-400 block">Soil Type</span><span className="font-semibold text-gray-900 capitalize">{selectedTank.soil_type}</span></div>
              )}
              {selectedTank.hatchery_name && (
                <div><span className="text-xs text-gray-400 block">Hatchery</span><span className="font-semibold text-gray-900">{selectedTank.hatchery_name}</span></div>
              )}
              {selectedTank.brooder && (
                <div><span className="text-xs text-gray-400 block">Brooder</span><span className="font-semibold text-gray-900">{selectedTank.brooder}</span></div>
              )}
              {selectedTank.dealer_name && (
                <div><span className="text-xs text-gray-400 block">Dealer</span><span className="font-semibold text-gray-900">{selectedTank.dealer_name}</span></div>
              )}
              {selectedTank._docDisplay && (
                <div><span className="text-xs text-gray-400 block">DOC</span><span className="font-semibold text-gray-900">{selectedTank._docDisplay}</span></div>
              )}
              {selectedTank.seed_date && (
                <div><span className="text-xs text-gray-400 block">Seed Date</span><span className="font-semibold text-gray-900">{String(selectedTank.seed_date).slice(0, 10)}</span></div>
              )}
              {selectedTank.stocking_quantity_lakhs != null && selectedTank.stocking_quantity_lakhs !== '' && (
                <div><span className="text-xs text-gray-400 block">Stocking</span><span className="font-semibold text-gray-900">{selectedTank.stocking_quantity_lakhs} Lakhs</span></div>
              )}
              {selectedTank.feed_type && (
                <div><span className="text-xs text-gray-400 block">Feed Type</span><span className="font-semibold text-gray-900">{selectedTank.feed_type}</span></div>
              )}
              {selectedTank.salesperson_name && (
                <div><span className="text-xs text-gray-400 block">Tech Exec</span><span className="font-semibold text-gray-900">{selectedTank.salesperson_name}</span></div>
              )}
              {selectedTank.manager_name && (
                <div><span className="text-xs text-gray-400 block">ASM</span><span className="font-semibold text-gray-900">{selectedTank.manager_name}</span></div>
              )}
            </div>

            {selectedTank.remarks && (
              <p className="text-xs text-gray-600 bg-gray-50 p-2.5 rounded-lg">{selectedTank.remarks}</p>
            )}

            <div className="pt-2 border-t border-gray-100 flex items-center justify-between">
              {selectedTank.latitude && selectedTank.longitude ? (
                <a
                  href={`https://www.google.com/maps?q=${selectedTank.latitude},${selectedTank.longitude}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs text-blue-600 hover:underline"
                >
                  Directions ({Number(selectedTank.latitude).toFixed(5)}, {Number(selectedTank.longitude).toFixed(5)}) ↗
                </a>
              ) : (
                <span className="text-xs text-gray-400">No GPS coordinates</span>
              )}
              <button type="button" onClick={() => setSelectedTank(null)} className="btn-secondary btn-sm">
                Close
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
