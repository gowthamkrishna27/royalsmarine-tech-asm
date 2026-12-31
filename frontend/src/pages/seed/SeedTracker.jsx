import { useState, useMemo } from 'react';
import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { clientService } from '../../services/clientService';
import { PageSpinner } from '../../components/common/Spinner';
import EmptyState from '../../components/common/EmptyState';
import {
  ArrowLeftIcon,
  MagnifyingGlassIcon,
  XMarkIcon,
  CircleStackIcon,
} from '@heroicons/react/24/outline';

const fmtNumber = (val) => {
  if (val === null || val === undefined || Number.isNaN(Number(val))) return '0';
  return Number(val).toLocaleString();
};

export default function SeedTracker() {
  const { user } = useAuth();
  const isASM = user?.role === 'sales_manager';
  const [search, setSearch] = useState('');
  const [techId, setTechId] = useState('');

  // Fetch team technicians for ASM filter dropdown
  const { data: filterMeta } = useQuery({
    queryKey: ['visit-filters'],
    queryFn: () => clientService.getFilters().then((r) => r.data.data),
    staleTime: 60000,
    enabled: isASM,
  });

  const techOptions = useMemo(() => {
    if (!filterMeta?.techs?.length || !user?.id) return [];
    const list = filterMeta.techs.filter((t) => String(t.manager_id) === String(user.id));
    const finalTechs = list.length > 0 ? list : filterMeta.techs;
    return finalTechs.map((t) => ({ value: String(t.id), label: t.name }));
  }, [filterMeta?.techs, user?.id]);

  const { data = {}, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['field-seed-tanks', techId],
    queryFn: () =>
      clientService
        .getSeedTanks({
          tech_id: techId || undefined,
          salesperson_id: techId || undefined,
        })
        .then((r) => r.data.data || {}),
    placeholderData: keepPreviousData,
  });

  const tanks = useMemo(() => {
    const allTanks = data.tanks || [];
    const q = search.trim().toLowerCase();
    if (!q) return allTanks;
    return allTanks.filter((t) => {
      const fields = [
        t.company_name,
        t.contact_person,
        t.tank_number,
        t.pond_name,
        t.village,
        t.district,
        t.farmer_phone,
        t.mobile,
      ];
      return fields.some((f) => String(f || '').toLowerCase().includes(q));
    });
  }, [data.tanks, search]);

  if (isLoading && !data.tanks) return <PageSpinner />;

  if (isError) {
    return (
      <div className="card p-8 text-center space-y-3 max-w-lg mx-auto mt-8">
        <p className="text-sm font-medium text-gray-900">Could not load seed tracker</p>
        <p className="text-xs text-gray-500">
          {error?.response?.data?.message || error?.message || 'Failed to fetch seed data'}
        </p>
        <button type="button" onClick={() => refetch()} className="btn-primary btn-sm mx-auto">
          Retry
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4 pb-8 fade-in">
      {/* Header */}
      <div className="flex items-center justify-between gap-3 pb-3 border-b border-gray-200">
        <div className="flex items-center gap-3">
          <Link
            to="/dashboard"
            className="w-8 h-8 rounded-lg border border-gray-200 bg-white hover:bg-gray-50 flex items-center justify-center text-gray-500 hover:text-gray-900 transition shrink-0"
            title="Back to Dashboard"
          >
            <ArrowLeftIcon className="w-4 h-4" />
          </Link>
          <div>
            <h1 className="text-xl font-bold text-gray-900 tracking-tight">Seed Tracker</h1>
            <p className="text-xs text-gray-500">Showing seed details for your assigned farmers</p>
          </div>
        </div>
      </div>

      {/* Search & Technician Filter (ASM) */}
      <div className="flex flex-col sm:flex-row gap-2.5">
        <div className="relative flex-1">
          <MagnifyingGlassIcon className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search farmer, tank, village, or mobile..."
            className="input pl-9 pr-8 text-xs sm:text-sm w-full"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 p-0.5"
              aria-label="Clear search"
            >
              <XMarkIcon className="w-4 h-4" />
            </button>
          )}
        </div>
        {isASM && (
          <select
            value={techId}
            onChange={(e) => setTechId(e.target.value)}
            className="input text-xs sm:text-sm sm:w-60 shrink-0"
            aria-label="Filter by Technical Executive"
          >
            <option value="">All Technical Executives</option>
            <option value={String(user?.id)}>Me</option>
            {techOptions.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
        )}
      </div>

      {/* Table / Cards */}
      <div className="card overflow-hidden">
        {tanks.length === 0 ? (
          <EmptyState
            title="No tanks found"
            description={search ? 'Try clearing your search filter.' : 'No assigned farmer tanks with seed data found.'}
            icon={CircleStackIcon}
          />
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden sm:block table-container">
              <table className="table w-full text-xs sm:text-sm">
                <thead>
                  <tr>
                    <th>Farmer / Tank</th>
                    <th className="text-right">Initial</th>
                    <th className="text-right">Reduced</th>
                    <th className="text-right">Current Seed</th>
                  </tr>
                </thead>
                <tbody>
                  {tanks.map((tank) => {
                    const isZero = Number(tank.current_seed || 0) === 0;
                    const tankLabel = tank.tank_number || tank.pond_name || `Tank #${tank.id}`;
                    const farmerName = tank.company_name || tank.contact_person || `Farmer #${tank.client_id}`;
                    return (
                      <tr key={tank.id}>
                        <td>
                          <Link
                            to={`/clients/${tank.client_id}`}
                            className="font-semibold text-gray-900 hover:text-blue-600 block"
                          >
                            {farmerName}
                          </Link>
                          <p className="text-xs text-gray-500">{tankLabel}</p>
                        </td>
                        <td className="text-right font-mono text-gray-800">
                          {fmtNumber(tank.initial_seed)}
                        </td>
                        <td className="text-right font-mono text-amber-600">
                          {Number(tank.reduced_seed || 0) > 0 ? `-${fmtNumber(tank.reduced_seed)}` : '0'}
                        </td>
                        <td className={`text-right font-mono font-bold ${isZero ? 'text-gray-400' : 'text-emerald-700'}`}>
                          {fmtNumber(tank.current_seed)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards */}
            <div className="sm:hidden divide-y divide-gray-100">
              {tanks.map((tank) => {
                const isZero = Number(tank.current_seed || 0) === 0;
                const tankLabel = tank.tank_number || tank.pond_name || `Tank #${tank.id}`;
                const farmerName = tank.company_name || tank.contact_person || `Farmer #${tank.client_id}`;
                return (
                  <div key={tank.id} className="p-3.5 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <Link
                          to={`/clients/${tank.client_id}`}
                          className="font-semibold text-sm text-gray-900 hover:text-blue-600 truncate block"
                        >
                          {farmerName}
                        </Link>
                        <p className="text-xs text-gray-500">{tankLabel}</p>
                      </div>
                    </div>
                    <div className="grid grid-cols-3 gap-2 pt-1 text-xs">
                      <div className="bg-gray-50 rounded-lg px-2.5 py-1.5">
                        <span className="text-[10px] text-gray-500 block">Initial</span>
                        <span className="font-mono font-semibold text-gray-900">{fmtNumber(tank.initial_seed)}</span>
                      </div>
                      <div className="bg-gray-50 rounded-lg px-2.5 py-1.5">
                        <span className="text-[10px] text-gray-500 block">Reduced</span>
                        <span className="font-mono font-semibold text-amber-600">
                          {Number(tank.reduced_seed || 0) > 0 ? `-${fmtNumber(tank.reduced_seed)}` : '0'}
                        </span>
                      </div>
                      <div className="bg-emerald-50/70 rounded-lg px-2.5 py-1.5">
                        <span className="text-[10px] text-emerald-700 block">Current</span>
                        <span className={`font-mono font-bold ${isZero ? 'text-gray-400' : 'text-emerald-700'}`}>
                          {fmtNumber(tank.current_seed)}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
