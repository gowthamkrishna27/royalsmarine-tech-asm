import { useState, useMemo, useEffect, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import { clientService } from '../../services/clientService';
import { downloadBlob } from '../../hooks/useApi';
import { useViewportPageSize } from '../../hooks/useViewportPageSize';
import { PageSpinner } from '../../components/common/Spinner';
import EmptyState from '../../components/common/EmptyState';
import Modal from '../../components/common/Modal';
import Pagination from '../../components/common/Pagination';
import {
  MagnifyingGlassIcon,
  XMarkIcon,
  ArrowDownTrayIcon,
} from '@heroicons/react/24/outline';

const fmtNumber = (val) => {
  if (val === null || val === undefined || isNaN(val)) return '0';
  return Number(val).toLocaleString();
};

const shortStatus = (status) => {
  if (status === 'Partially Harvested') return 'Partial';
  if (status === 'Fully Harvested') return 'Harvested';
  if (status === 'Farmer Closed') return 'Closed';
  return status || '—';
};

export default function SeedTracker() {
  const [search, setSearch] = useState('');
  const [regionFilter, setRegionFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [selectedTank, setSelectedTank] = useState(null);
  const [exporting, setExporting] = useState(false);
  const [page, setPage] = useState(1);
  const tableContainerRef = useRef(null);

  const pageSize = useViewportPageSize({
    containerRef: tableContainerRef,
    headerOffset: 385,
    footerOffset: 62,
    rowHeight: 38,
    mobileHeaderOffset: 410,
    mobileRowHeight: 68,
    min: 4,
    max: 24,
  });

  const { data = {}, isLoading, error, refetch } = useQuery({
    queryKey: ['seed-tanks-data'],
    queryFn: () =>
      clientService
        .getSeedTanks()
        .then((r) => r.data.data || {}),
    placeholderData: (prev) => prev,
  });

  const allTanks = useMemo(() => data.tanks || [], [data.tanks]);
  const summary = useMemo(() => data.summary || {}, [data.summary]);

  const availableRegions = useMemo(() => {
    if (data.available_regions?.length) return data.available_regions;
    const set = new Set();
    allTanks.forEach((t) => {
      if (t.region) set.add(t.region);
    });
    return Array.from(set).sort();
  }, [data.available_regions, allTanks]);

  const filteredTanks = useMemo(() => {
    let list = allTanks;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      list = list.filter((t) =>
        [t.company_name, t.contact_person, t.tank_number, t.pond_name, t.farmer_phone, t.village, t.district, t.region]
          .some((field) => field && String(field).toLowerCase().includes(q))
      );
    }
    if (regionFilter) {
      const rLower = regionFilter.trim().toLowerCase();
      list = list.filter((t) => (t.region || '').toLowerCase() === rLower);
    }
    if (statusFilter) {
      const sLower = statusFilter.trim().toLowerCase();
      if (sLower === 'active') {
        list = list.filter((t) => t.current_seed > 0);
      } else if (sLower === 'partial') {
        list = list.filter((t) => t.seed_status === 'Partially Harvested');
      } else if (sLower === 'harvested') {
        list = list.filter((t) => t.seed_status === 'Fully Harvested');
      } else if (sLower === 'closed') {
        list = list.filter((t) => t.seed_status === 'Farmer Closed');
      }
    }
    return list;
  }, [allTanks, search, regionFilter, statusFilter]);

  useEffect(() => {
    setPage(1);
  }, [search, regionFilter, statusFilter, pageSize]);

  const total = filteredTanks.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(page, totalPages);

  const pagedTanks = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredTanks.slice(start, start + pageSize);
  }, [filteredTanks, safePage, pageSize]);

  const paginationMeta = {
    page: safePage,
    limit: pageSize,
    total,
    totalPages,
    hasPrev: safePage > 1,
    hasNext: safePage < totalPages,
  };

  const handleExport = async () => {
    try {
      setExporting(true);
      const res = await clientService.exportSeed({
        search: search || undefined,
        region: regionFilter || undefined,
        status: statusFilter || undefined,
      });
      downloadBlob(res.data, 'tank-seed-report.xlsx');
      toast.success('Exported successfully');
    } catch {
      toast.error('Export failed');
    } finally {
      setExporting(false);
    }
  };

  const handleResetFilters = () => {
    setSearch('');
    setRegionFilter('');
    setStatusFilter('');
    setPage(1);
  };

  const hasActiveFilters = Boolean(search || regionFilter || statusFilter);

  if (isLoading) return <PageSpinner />;

  if (error) {
    return (
      <div className="card p-8 text-center space-y-3">
        <p className="text-sm font-semibold text-gray-900">Failed to load seed tracker</p>
        <p className="text-xs text-gray-500">
          {error.response?.data?.message || error.message || 'Server error'}
        </p>
        <button type="button" onClick={() => refetch()} className="btn-secondary btn-sm mx-auto">
          Retry
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-[clamp(0.625rem,1.4vh,1rem)] fade-in">
      {/* Page Header */}
      <div className="page-header !mb-0">
        <h1 className="page-title">Seed Tracker</h1>
        <button
          type="button"
          onClick={handleExport}
          disabled={exporting || filteredTanks.length === 0}
          className="btn-secondary btn-sm inline-flex items-center gap-1.5 disabled:opacity-50"
        >
          <ArrowDownTrayIcon className="w-3.5 h-3.5 text-gray-500" />
          <span>{exporting ? 'Exporting...' : 'Export'}</span>
        </button>
      </div>

      {/* Minimal Summary Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-[clamp(0.5rem,1.2vh,1rem)]">
        <div className="stat-card !flex-col !items-start !gap-0.5 min-w-0">
          <span className="stat-label truncate w-full">Stocked Seed</span>
          <p className="stat-value tabular-nums truncate w-full">
            {fmtNumber(summary.total_initial_seed)}
          </p>
        </div>

        <div className="stat-card !flex-col !items-start !gap-0.5 min-w-0">
          <span className="stat-label truncate w-full">Active Seed</span>
          <p className="stat-value tabular-nums truncate w-full">
            {fmtNumber(summary.total_current_seed)}
          </p>
        </div>

        <div className="stat-card !flex-col !items-start !gap-0.5 min-w-0">
          <span className="stat-label truncate w-full">Reduced Seed</span>
          <p className="stat-value tabular-nums truncate w-full">
            {fmtNumber(summary.total_reduced_seed)}
          </p>
        </div>

        <div className="stat-card !flex-col !items-start !gap-0.5 min-w-0">
          <span className="stat-label truncate w-full">Active Tanks</span>
          <p className="stat-value tabular-nums truncate w-full">
            {summary.active_tanks ?? 0}
            <span className="text-[clamp(0.68rem,0.9vw,0.8rem)] font-normal text-gray-400 ml-1">
              / {summary.total_tanks ?? 0}
            </span>
          </p>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="bg-white rounded-xl border border-gray-200 p-[clamp(0.45rem,0.9vh,0.625rem)]">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[140px]">
            <MagnifyingGlassIcon className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search farmer, tank, region..."
              className="h-8 w-full pl-8 pr-7 text-xs rounded-lg border border-gray-200 text-gray-900 bg-white placeholder-gray-400 hover:border-gray-300 focus:outline-none focus:ring-1 focus:ring-gray-400 transition"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
              >
                <XMarkIcon className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <select
            value={regionFilter}
            onChange={(e) => setRegionFilter(e.target.value)}
            className="h-8 px-2.5 text-xs font-medium rounded-lg border border-gray-200 bg-white text-gray-700 hover:border-gray-300 focus:outline-none focus:ring-1 focus:ring-gray-400 cursor-pointer min-w-[125px]"
          >
            <option value="">All Regions</option>
            {availableRegions.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-8 px-2.5 text-xs font-medium rounded-lg border border-gray-200 bg-white text-gray-700 hover:border-gray-300 focus:outline-none focus:ring-1 focus:ring-gray-400 cursor-pointer min-w-[130px]"
          >
            <option value="">All Status</option>
            <option value="active">Active Seed</option>
            <option value="partial">Partially Harvested</option>
            <option value="harvested">Fully Harvested</option>
            <option value="closed">Farmer Closed</option>
          </select>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={handleResetFilters}
              className="h-8 px-2.5 rounded-lg border border-gray-200 bg-white text-gray-600 hover:bg-gray-50 text-xs font-medium inline-flex items-center gap-1 transition cursor-pointer shrink-0"
            >
              <XMarkIcon className="w-3.5 h-3.5 text-gray-400" />
              <span>Reset</span>
            </button>
          )}
        </div>
      </div>

      {/* Table / Cards */}
      <div ref={tableContainerRef} className="card overflow-hidden">
        {filteredTanks.length === 0 ? (
          <EmptyState
            title="No tanks found"
            action={
              hasActiveFilters ? (
                <button type="button" onClick={handleResetFilters} className="btn-secondary btn-sm">
                  Clear Filters
                </button>
              ) : null
            }
          />
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block table-container border-0 rounded-none">
              <table className="table">
                <thead>
                  <tr>
                    <th>Farmer</th>
                    <th>Tank</th>
                    <th>Region</th>
                    <th>DOC</th>
                    <th className="text-right">Initial</th>
                    <th className="text-right">Reduced</th>
                    <th className="text-right">Current</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {pagedTanks.map((tank) => {
                    const isZero = tank.current_seed === 0;
                    const farmerName =
                      tank.company_name || tank.contact_person || `Farmer #${tank.client_id}`;
                    return (
                      <tr
                        key={tank.id}
                        className="cursor-pointer"
                        onClick={() => setSelectedTank(tank)}
                      >
                        <td className="font-medium text-gray-900 max-w-[18vw] truncate">
                          {farmerName}
                        </td>
                        <td className="text-gray-700 whitespace-nowrap">
                          {tank.tank_number}
                        </td>
                        <td className="text-gray-600 max-w-[12vw] truncate">
                          {tank.region || '—'}
                        </td>
                        <td className="text-gray-600 tabular-nums whitespace-nowrap">
                          {tank.doc !== null && tank.doc !== undefined ? `${tank.doc}d` : '—'}
                        </td>
                        <td className="text-right text-gray-600 tabular-nums whitespace-nowrap">
                          {fmtNumber(tank.initial_seed)}
                        </td>
                        <td className="text-right text-gray-500 tabular-nums whitespace-nowrap">
                          {tank.reduced_seed > 0 ? `-${fmtNumber(tank.reduced_seed)}` : '0'}
                        </td>
                        <td
                          className={`text-right tabular-nums whitespace-nowrap ${
                            isZero ? 'text-gray-400' : 'font-semibold text-gray-900'
                          }`}
                        >
                          {fmtNumber(tank.current_seed)}
                        </td>
                        <td className="text-gray-700 whitespace-nowrap">
                          {shortStatus(tank.seed_status)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile / Narrow Scale List */}
            <div className="md:hidden divide-y divide-gray-100">
              {pagedTanks.map((tank) => {
                const farmerName =
                  tank.company_name || tank.contact_person || `Farmer #${tank.client_id}`;
                return (
                  <button
                    key={tank.id}
                    type="button"
                    onClick={() => setSelectedTank(tank)}
                    className="w-full text-left px-3.5 py-2.5 hover:bg-gray-50 transition flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-gray-900 truncate">{farmerName}</p>
                      <p className="text-[11px] text-gray-500 truncate mt-0.5">
                        {tank.tank_number}
                        {tank.region ? ` · ${tank.region}` : ''}
                        {tank.doc !== null && tank.doc !== undefined ? ` · DOC ${tank.doc}` : ''}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-xs font-semibold text-gray-900 tabular-nums">
                        {fmtNumber(tank.current_seed)}
                      </p>
                      <p className="text-[11px] text-gray-500">{shortStatus(tank.seed_status)}</p>
                    </div>
                  </button>
                );
              })}
            </div>

            <Pagination meta={paginationMeta} onPageChange={setPage} />
          </>
        )}
      </div>

      {/* Tank Details Modal */}
      {selectedTank && (
        <TankSeedModal tank={selectedTank} onClose={() => setSelectedTank(null)} />
      )}
    </div>
  );
}

function TankSeedModal({ tank, onClose }) {
  const isZero = tank.current_seed === 0;
  const partials = tank.partial_harvests || [];
  const farmerName = tank.company_name || tank.contact_person || `Farmer #${tank.client_id}`;

  return (
    <Modal open={true} onClose={onClose} title="Tank Seed Details" size="md">
      <div className="space-y-3.5">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 pb-3 border-b border-gray-100">
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-gray-900 truncate">{tank.tank_number}</h3>
            <p className="text-xs text-gray-500 truncate mt-0.5">
              {farmerName}
              {tank.region ? ` · ${tank.region}` : ''}
              {tank.doc !== null && tank.doc !== undefined ? ` · DOC ${tank.doc}` : ''}
            </p>
          </div>
          <span className="text-xs font-medium text-gray-700 shrink-0">
            {shortStatus(tank.seed_status)}
          </span>
        </div>

        {/* Metrics */}
        <div className="grid grid-cols-3 gap-2.5 text-center">
          <div className="p-2.5 rounded-lg border border-gray-200 bg-white">
            <p className="text-[11px] font-medium text-gray-500">Stocked</p>
            <p className="text-sm font-bold text-gray-900 tabular-nums mt-0.5">
              {fmtNumber(tank.initial_seed)}
            </p>
          </div>

          <div className="p-2.5 rounded-lg border border-gray-200 bg-white">
            <p className="text-[11px] font-medium text-gray-500">Reduced</p>
            <p className="text-sm font-bold text-gray-700 tabular-nums mt-0.5">
              {tank.reduced_seed > 0 ? `-${fmtNumber(tank.reduced_seed)}` : '0'}
            </p>
          </div>

          <div className="p-2.5 rounded-lg border border-gray-200 bg-white">
            <p className="text-[11px] font-medium text-gray-500">Current</p>
            <p
              className={`text-sm font-bold tabular-nums mt-0.5 ${
                isZero ? 'text-gray-400' : 'text-gray-900'
              }`}
            >
              {fmtNumber(tank.current_seed)}
            </p>
          </div>
        </div>

        {/* Reduction Note */}
        {tank.reduction_reason && tank.reduction_reason !== 'None' && (
          <div className="px-3 py-2 rounded-lg border border-gray-200 bg-gray-50 text-xs text-gray-700">
            {tank.reduction_reason}
          </div>
        )}

        {/* Partial Harvests */}
        {partials.length > 0 && (
          <div className="space-y-1.5">
            <h4 className="text-[11px] font-semibold text-gray-500 uppercase tracking-wider">
              Partial Harvests ({partials.length})
            </h4>
            <div className="border border-gray-200 rounded-lg overflow-hidden">
              <table className="w-full divide-y divide-gray-100 text-left text-xs">
                <thead className="bg-gray-50 text-[11px] text-gray-500 font-medium">
                  <tr>
                    <th className="py-1.5 px-2.5">Date</th>
                    <th className="py-1.5 px-2.5">DOC</th>
                    <th className="py-1.5 px-2.5">Biomass</th>
                    <th className="py-1.5 px-2.5">Count</th>
                    <th className="py-1.5 px-2.5 text-right">Reduced</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 bg-white">
                  {partials.map((ph, idx) => (
                    <tr key={idx}>
                      <td className="py-1.5 px-2.5 text-gray-700">{ph.date || '—'}</td>
                      <td className="py-1.5 px-2.5 text-gray-600 tabular-nums">
                        {ph.doc ? `${ph.doc}d` : '—'}
                      </td>
                      <td className="py-1.5 px-2.5 text-gray-700 tabular-nums">
                        {ph.harvested_quantity || ph.harvested_biomass || ph.biomass || '—'} kg
                      </td>
                      <td className="py-1.5 px-2.5 text-gray-600 tabular-nums">{ph.count || '—'}</td>
                      <td className="py-1.5 px-2.5 text-right font-medium text-gray-900 tabular-nums">
                        -{fmtNumber(ph.seed_reduced)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Final Harvest */}
        {tank.final_harvest && (
          <div className="px-3 py-2 rounded-lg border border-gray-200 bg-gray-50 text-xs text-gray-700">
            <span className="font-semibold text-gray-900">Final Harvest:</span>{' '}
            {tank.final_harvest.date || '—'} · DOC {tank.final_harvest.doc || '—'} · Count{' '}
            {tank.final_harvest.count || '—'} ·{' '}
            {tank.final_harvest.harvested_quantity || tank.final_harvest.total_biomass || '—'} kg
          </div>
        )}

        {/* Closed Notice */}
        {tank.seed_status === 'Farmer Closed' && (
          <div className="px-3 py-2 rounded-lg border border-gray-200 bg-gray-50 text-xs text-gray-700">
            Farmer closed ({tank.farmer_status?.replace('_', ' ') || 'closed'}). Seed reduced to 0.
          </div>
        )}

        {/* Footer */}
        <div className="flex items-center justify-between pt-1">
          {tank.client_id ? (
            <Link
              to={`/clients/${tank.client_id}`}
              className="text-xs font-medium text-blue-600 hover:text-blue-700"
            >
              Open farmer →
            </Link>
          ) : (
            <span />
          )}
          <button type="button" onClick={onClose} className="btn-secondary btn-sm">
            Close
          </button>
        </div>
      </div>
    </Modal>
  );
}
