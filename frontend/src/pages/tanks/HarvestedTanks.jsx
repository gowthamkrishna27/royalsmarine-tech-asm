import { useState, useMemo } from 'react';
import { useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { clientService } from '../../services/clientService';
import { reportApi } from '../../services/api';
import { downloadBlob } from '../../hooks/useApi';
import { PageSpinner } from '../../components/common/Spinner';
import toast from 'react-hot-toast';
import {
  ArchiveBoxArrowDownIcon,
  MagnifyingGlassIcon,
  UserIcon,
  XMarkIcon,
  ArrowDownTrayIcon,
  ArrowLeftIcon,
  ArrowPathIcon,
} from '@heroicons/react/24/outline';

const getSurvivalColor = (num) => {
  if (!Number.isFinite(num)) return 'text-gray-700';
  if (num < 50) return 'text-red-600';
  if (num <= 100) return 'text-blue-600';
  return 'text-emerald-600';
};

const getTankMetrics = (tank) => {
  const finalH = tank.harvest_info?.final_harvest || null;
  const partials = Array.isArray(tank.harvest_info?.partial_harvests)
    ? tank.harvest_info.partial_harvests
    : [];
  const visits = Array.isArray(tank.visits_history) ? tank.visits_history : [];

  const finalBiomassRaw = finalH?.harvested_biomass || finalH?.harvested_quantity || finalH?.total_biomass || null;
  const finalBiomassNum = parseFloat(finalBiomassRaw || 0) || 0;
  const partialBiomassSum = partials.reduce(
    (sum, p) => sum + (parseFloat(p.harvested_biomass || p.harvested_quantity || p.biomass || 0) || 0),
    0
  );
  const totalBiomass = partialBiomassSum + finalBiomassNum;

  const finalVisit = finalH?.visit_id ? visits.find((v) => String(v.id) === String(finalH.visit_id)) : null;
  const finalFeedRaw = finalH?.total_feed
    || finalH?.feed
    || finalH?.cumulative_feed
    || finalVisit?.harvest_details?.derived?.total_feed
    || finalVisit?.feeding_details?.cumulative_feed
    || finalVisit?.feeding_details?.total_feed
    || null;
  const partialFeedSum = partials.reduce((sum, p) => {
    const direct = parseFloat(p.total_feed || p.feed || p.feed_consumption || p.cumulative_feed || 0) || 0;
    return sum + (direct > 0 ? direct : 0);
  }, 0);
  let finalFeedNum = parseFloat(String(finalFeedRaw || 0).replace(/kg/i, '').trim()) || 0;
  if (finalFeedNum <= 0 && partialFeedSum <= 0) {
    for (const p of partials) {
      if (!p.visit_id) continue;
      const pv = visits.find((v) => String(v.id) === String(p.visit_id));
      const vf = parseFloat(pv?.harvest_details?.derived?.total_feed || pv?.feeding_details?.cumulative_feed || 0) || 0;
      if (vf > finalFeedNum) finalFeedNum = vf;
    }
  }
  const totalFeed = partialFeedSum + finalFeedNum;
  const fcr = totalFeed > 0 && totalBiomass > 0
    ? (totalFeed / totalBiomass).toFixed(2)
    : (finalH?.fcr || tank.fcr || null);

  const partialSeedSum = partials.reduce((sum, p) => {
    const b = parseFloat(p.harvested_biomass || p.harvested_quantity || p.biomass || 0) || 0;
    const c = parseFloat(p.count || 0) || 0;
    return sum + (b > 0 && c > 0 ? b * c : 0);
  }, 0);
  const finalCountNum = parseFloat(finalH?.count || 0) || 0;
  const totalSeedHarvested = partialSeedSum + (finalBiomassNum > 0 && finalCountNum > 0 ? finalBiomassNum * finalCountNum : 0);
  const rawSeed = parseFloat(tank.stocking_quantity_lakhs);
  const seedStocked = Number.isFinite(rawSeed) && rawSeed > 0 ? (rawSeed < 1000 ? rawSeed * 100000 : rawSeed) : 0;
  const survivalNum = totalSeedHarvested > 0 && seedStocked > 0
    ? (totalSeedHarvested / seedStocked) * 100
    : parseFloat(finalH?.survival_rate);

  return {
    finalH,
    partials,
    visits,
    finalBiomassNum,
    finalFeedNum,
    totalBiomass,
    totalFeed,
    fcr,
    survivalNum: Number.isFinite(survivalNum) ? survivalNum : NaN,
    hasFinal: Boolean(tank.has_final_harvest || tank.status === 'harvested' || (finalH && Object.values(finalH).some((v) => v !== null && v !== undefined && String(v).trim() !== ''))),
  };
};

export default function HarvestedTanks() {
  const { hasRole } = useAuth();
  const canStartNewCycle = hasRole('super_admin', 'admin', 'sales_manager');
  const [search, setSearch] = useState('');
  const [districtFilter, setDistrictFilter] = useState('');
  const [selectedTank, setSelectedTank] = useState(null);
  const [openNewCycleOnModal, setOpenNewCycleOnModal] = useState(false);
  const [downloading, setDownloading] = useState(false);

  const { data: rawTanks = [], isLoading, error, refetch } = useQuery({
    queryKey: ['harvested-tanks'],
    queryFn: () => clientService.getHarvestedTanks({}).then((r) => r.data.data || []),
    placeholderData: keepPreviousData,
  });

  const districts = useMemo(
    () => Array.from(new Set(rawTanks.map((t) => t.district).filter(Boolean))).sort(),
    [rawTanks]
  );

  const tanks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rawTanks.filter((t) => {
      if (districtFilter && String(t.district || '') !== districtFilter) return false;
      if (!q) return true;
      return [t.company_name, t.contact_person, t.tank_number, t.pond_name, t.village, t.district, t.farmer_phone]
        .some((f) => String(f || '').toLowerCase().includes(q));
    });
  }, [rawTanks, search, districtFilter]);

  const handleExport = async () => {
    setDownloading(true);
    try {
      const res = await reportApi.export({
        type: 'harvest_data',
        district: districtFilter || undefined,
      });
      downloadBlob(res.data, `Harvesting_Data_Sheet_${new Date().toISOString().slice(0, 10)}.xlsx`);
      toast.success('Downloaded Harvesting Data Sheet');
    } catch {
      toast.error('Download failed');
    } finally {
      setDownloading(false);
    }
  };

  if (isLoading && rawTanks.length === 0) return <PageSpinner />;

  return (
    <div className="space-y-4 max-w-5xl mx-auto pb-8 fade-in">
      {/* Minimal Header */}
      <div className="flex items-center justify-between gap-2 pb-3 border-b border-gray-200">
        <div className="flex items-center gap-2.5 min-w-0">
          <Link
            to="/dashboard"
            className="w-8 h-8 rounded-lg border border-gray-200 bg-white hover:bg-gray-50 flex items-center justify-center text-gray-500 hover:text-gray-900 transition shrink-0"
            aria-label="Back to Dashboard"
          >
            <ArrowLeftIcon className="w-4 h-4" />
          </Link>
          <div className="min-w-0">
            <h1 className="text-lg sm:text-xl font-bold text-gray-900 truncate">Harvested Tanks</h1>
            <p className="text-xs text-gray-500">{tanks.length} {tanks.length === 1 ? 'tank' : 'tanks'}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={handleExport}
          disabled={downloading}
          className="btn-secondary btn-sm inline-flex items-center gap-1.5 text-xs shrink-0"
        >
          <ArrowDownTrayIcon className="w-4 h-4" />
          <span className="hidden sm:inline">{downloading ? 'Exporting...' : 'Export Excel'}</span>
        </button>
      </div>

      {/* Compact Filters */}
      <div className="flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1">
          <MagnifyingGlassIcon className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search farmer, tank, village..."
            className="input pl-9 pr-8 text-xs sm:text-sm py-2 w-full"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
              aria-label="Clear search"
            >
              <XMarkIcon className="w-4 h-4" />
            </button>
          )}
        </div>
        {districts.length > 0 && (
          <select
            value={districtFilter}
            onChange={(e) => setDistrictFilter(e.target.value)}
            className="input text-xs sm:text-sm py-2 sm:w-44 shrink-0"
          >
            <option value="">All Districts</option>
            {districts.map((d) => (
              <option key={d} value={d}>{d}</option>
            ))}
          </select>
        )}
      </div>

      {/* Error State */}
      {error ? (
        <div className="card p-6 text-center space-y-2">
          <p className="text-sm font-medium text-gray-900">Could not load harvested tanks</p>
          <button type="button" onClick={() => refetch()} className="btn-secondary btn-sm mx-auto">Retry</button>
        </div>
      ) : tanks.length === 0 ? (
        <div className="card p-10 text-center space-y-2">
          <ArchiveBoxArrowDownIcon className="w-8 h-8 text-gray-300 mx-auto" />
          <p className="text-sm font-semibold text-gray-800">No harvested tanks found</p>
          <p className="text-xs text-gray-500">
            {search || districtFilter ? 'Try clearing your filters.' : 'Completed harvest tanks will appear here.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {tanks.map((tank) => {
            const m = getTankMetrics(tank);
            return (
              <div
                key={tank.id}
                className="bg-white border border-gray-200 rounded-xl overflow-hidden flex flex-col hover:border-gray-300 transition"
              >
                <div className="p-3.5 space-y-2.5 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="text-sm font-bold text-gray-900 truncate">
                        {tank.tank_number || tank.pond_name || `Tank #${tank.id}`}
                      </h3>
                      <p className="text-xs text-gray-500 truncate">
                        {tank.company_name || '—'}
                        {tank.village ? ` · ${tank.village}` : ''}
                      </p>
                    </div>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold shrink-0 ${m.hasFinal ? 'bg-amber-50 text-amber-700 border border-amber-200' : 'bg-blue-50 text-blue-700 border border-blue-200'}`}>
                      {m.hasFinal ? 'Harvested' : 'Partial'}
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-1.5 text-center text-[11px] bg-gray-50 rounded-lg p-2 border border-gray-100">
                    <div>
                      <span className="text-[10px] text-gray-400 block">Biomass</span>
                      <span className="font-semibold font-mono text-gray-900">
                        {m.totalBiomass > 0 ? `${Math.round(m.totalBiomass).toLocaleString()} kg` : '—'}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] text-gray-400 block">FCR</span>
                      <span className="font-semibold font-mono text-blue-700">
                        {m.fcr || '—'}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] text-gray-400 block">Survival</span>
                      <span className={`font-semibold font-mono ${getSurvivalColor(m.survivalNum)}`}>
                        {Number.isFinite(m.survivalNum) ? `${m.survivalNum.toFixed(1)}%` : '—'}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="px-3.5 py-2 bg-gray-50 border-t border-gray-100 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => { setOpenNewCycleOnModal(false); setSelectedTank(tank); }}
                    className="text-xs font-medium text-blue-600 hover:underline cursor-pointer"
                  >
                    Details
                  </button>
                  {canStartNewCycle && m.hasFinal && (
                    <button
                      type="button"
                      onClick={() => { setOpenNewCycleOnModal(true); setSelectedTank(tank); }}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 px-2.5 py-1 text-[11px] font-semibold cursor-pointer transition"
                    >
                      <ArrowPathIcon className="w-3.5 h-3.5" />
                      Start New Cycle
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {selectedTank && (
        <TankDetailModal
          tank={selectedTank}
          initialShowNewCycle={openNewCycleOnModal}
          onClose={() => { setSelectedTank(null); setOpenNewCycleOnModal(false); }}
        />
      )}
    </div>
  );
}

function TankDetailModal({ tank, initialShowNewCycle = false, onClose }) {
  const { hasRole } = useAuth();
  const m = getTankMetrics(tank);
  const canStartNewCycle = hasRole('super_admin', 'admin', 'sales_manager') && m.hasFinal;
  const queryClient = useQueryClient();
  const [showNewCycleForm, setShowNewCycleForm] = useState(Boolean(initialShowNewCycle && canStartNewCycle));
  const [cycleSeedDate, setCycleSeedDate] = useState(new Date().toISOString().slice(0, 10));
  const [cycleSeedQty, setCycleSeedQty] = useState('');
  const [cycleDoc, setCycleDoc] = useState('0');
  const [cycleHatcheryName, setCycleHatcheryName] = useState('');
  const [startingCycle, setStartingCycle] = useState(false);

  const handleStartNewCycle = async () => {
    setStartingCycle(true);
    try {
      await clientService.startNewCycle(tank.id, {
        seed_date: cycleSeedDate || undefined,
        stocking_quantity_lakhs: cycleSeedQty !== '' ? cycleSeedQty : undefined,
        doc: cycleDoc !== '' ? cycleDoc : 0,
        hatchery_name: cycleHatcheryName.trim() || undefined,
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['harvested-tanks'] }),
        queryClient.invalidateQueries({ queryKey: ['field-seed-tanks'] }),
        queryClient.invalidateQueries({ queryKey: ['client'] }),
        queryClient.invalidateQueries({ queryKey: ['clients'] }),
      ]);
      toast.success('Tank moved to new cycle');
      onClose();
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Failed to move tank to new cycle');
    } finally {
      setStartingCycle(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="bg-white w-full sm:max-w-2xl rounded-t-2xl sm:rounded-2xl shadow-xl max-h-[90vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 py-3 border-b border-gray-100 flex items-center justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <h2 className="text-base font-bold text-gray-900 truncate">
              {tank.tank_number || tank.pond_name || `Tank #${tank.id}`}
            </h2>
            <p className="text-xs text-gray-500 truncate">
              {tank.company_name || '—'}
              {tank.area_acres ? ` · ${Number(tank.area_acres).toFixed(2)} ac` : ''}
              {tank.stocking_quantity_lakhs ? ` · ${tank.stocking_quantity_lakhs} L` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100 flex items-center justify-center shrink-0"
            aria-label="Close"
          >
            <XMarkIcon className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 overflow-y-auto space-y-4 flex-1 text-xs">
          {/* Combined Summary */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
            <div className="p-2.5 rounded-xl bg-gray-50 border border-gray-100">
              <span className="text-[10px] text-gray-500 block">Total Biomass</span>
              <span className="text-sm font-bold font-mono text-gray-900">
                {m.totalBiomass > 0 ? `${Math.round(m.totalBiomass).toLocaleString()} kg` : '—'}
              </span>
            </div>
            <div className="p-2.5 rounded-xl bg-gray-50 border border-gray-100">
              <span className="text-[10px] text-gray-500 block">Total Feed</span>
              <span className="text-sm font-bold font-mono text-gray-900">
                {m.totalFeed > 0 ? `${Math.round(m.totalFeed).toLocaleString()} kg` : '—'}
              </span>
            </div>
            <div className="p-2.5 rounded-xl bg-gray-50 border border-gray-100">
              <span className="text-[10px] text-gray-500 block">FCR</span>
              <span className="text-sm font-bold font-mono text-blue-700">
                {m.fcr || '—'}
              </span>
            </div>
            <div className="p-2.5 rounded-xl bg-gray-50 border border-gray-100">
              <span className="text-[10px] text-gray-500 block">Survival</span>
              <span className={`text-sm font-bold font-mono ${getSurvivalColor(m.survivalNum)}`}>
                {Number.isFinite(m.survivalNum) ? `${m.survivalNum.toFixed(1)}%` : '—'}
              </span>
            </div>
          </div>

          {/* Final Harvest */}
          {m.hasFinal && m.finalH && (
            <div className="border border-gray-200 rounded-xl p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-gray-900">Final Harvest</span>
                {m.finalH.date && <span className="text-[11px] font-mono text-gray-500">{String(m.finalH.date).slice(0, 10)}</span>}
              </div>
              <div className="grid grid-cols-3 sm:grid-cols-5 gap-2 text-center">
                <div className="p-1.5 bg-gray-50 rounded-lg"><span className="text-[10px] text-gray-400 block">DOC</span><strong className="font-mono">{m.finalH.doc || '—'}</strong></div>
                <div className="p-1.5 bg-gray-50 rounded-lg"><span className="text-[10px] text-gray-400 block">Count</span><strong className="font-mono">{m.finalH.count || '—'}</strong></div>
                <div className="p-1.5 bg-gray-50 rounded-lg"><span className="text-[10px] text-gray-400 block">ABW</span><strong className="font-mono">{m.finalH.abw ? `${m.finalH.abw} g` : '—'}</strong></div>
                <div className="p-1.5 bg-gray-50 rounded-lg"><span className="text-[10px] text-gray-400 block">Biomass</span><strong className="font-mono">{m.finalBiomassNum > 0 ? `${Math.round(m.finalBiomassNum).toLocaleString()} kg` : '—'}</strong></div>
                <div className="p-1.5 bg-gray-50 rounded-lg"><span className="text-[10px] text-gray-400 block">Feed</span><strong className="font-mono">{m.finalFeedNum > 0 ? `${Math.round(m.finalFeedNum).toLocaleString()} kg` : '—'}</strong></div>
              </div>
            </div>
          )}

          {/* Partial Harvests */}
          {m.partials.length > 0 && (
            <div className="border border-gray-200 rounded-xl overflow-hidden">
              <div className="px-3 py-2 bg-gray-50 border-b border-gray-100 font-semibold text-gray-900">
                Partial Harvests ({m.partials.length})
              </div>
              <div className="overflow-x-auto">
                <table className="min-w-full text-[11px] divide-y divide-gray-100">
                  <thead className="bg-white text-gray-500">
                    <tr>
                      <th className="px-3 py-1.5 text-left font-medium">#</th>
                      <th className="px-3 py-1.5 text-left font-medium">Date</th>
                      <th className="px-3 py-1.5 text-left font-medium">DOC</th>
                      <th className="px-3 py-1.5 text-left font-medium">Count</th>
                      <th className="px-3 py-1.5 text-left font-medium">Biomass</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {m.partials.map((p, idx) => (
                      <tr key={idx}>
                        <td className="px-3 py-1.5 text-gray-500">{p.harvest_no || idx + 1}</td>
                        <td className="px-3 py-1.5 font-mono text-gray-700">{p.date ? String(p.date).slice(0, 10) : '—'}</td>
                        <td className="px-3 py-1.5 font-mono text-gray-700">{p.doc || '—'}</td>
                        <td className="px-3 py-1.5 font-mono text-gray-700">{p.count || '—'}</td>
                        <td className="px-3 py-1.5 font-mono text-gray-900 font-medium">
                          {p.harvested_biomass || p.harvested_quantity || p.biomass ? `${p.harvested_biomass || p.harvested_quantity || p.biomass} kg` : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Inline Start New Cycle Form */}
        {canStartNewCycle && showNewCycleForm && (
          <div className="px-4 py-3 bg-emerald-50 border-t border-emerald-200 space-y-2.5 shrink-0">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-emerald-900 flex items-center gap-1.5">
                <ArrowPathIcon className="w-4 h-4 text-emerald-600" />
                Start New Cycle
              </span>
              <button
                type="button"
                onClick={() => setShowNewCycleForm(false)}
                className="text-xs text-gray-500 hover:text-gray-800 cursor-pointer"
              >
                Cancel
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
              <div>
                <label className="text-[10px] font-medium text-gray-600 block mb-0.5">New Seed Date</label>
                <input
                  type="date"
                  value={cycleSeedDate}
                  onChange={(e) => setCycleSeedDate(e.target.value)}
                  className="input text-xs py-1 bg-white w-full"
                />
              </div>
              <div>
                <label className="text-[10px] font-medium text-gray-600 block mb-0.5">Seed Qty (Lakhs)</label>
                <input
                  type="number"
                  step="0.01"
                  value={cycleSeedQty}
                  onChange={(e) => setCycleSeedQty(e.target.value)}
                  placeholder="e.g. 2.50"
                  className="input text-xs py-1 bg-white w-full"
                />
              </div>
              <div>
                <label className="text-[10px] font-medium text-gray-600 block mb-0.5">Initial DOC</label>
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={cycleDoc}
                  onChange={(e) => setCycleDoc(e.target.value)}
                  className="input text-xs py-1 bg-white font-mono w-full"
                />
              </div>
              <div>
                <label className="text-[10px] font-medium text-gray-600 block mb-0.5">Hatchery Name</label>
                <input
                  type="text"
                  value={cycleHatcheryName}
                  onChange={(e) => setCycleHatcheryName(e.target.value)}
                  placeholder="Enter hatchery name"
                  className="input text-xs py-1 bg-white w-full"
                />
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                disabled={startingCycle}
                onClick={handleStartNewCycle}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50 px-4 py-1.5 text-xs font-semibold cursor-pointer transition"
              >
                <ArrowPathIcon className="w-3.5 h-3.5" />
                {startingCycle ? 'Moving...' : 'Confirm New Cycle'}
              </button>
            </div>
          </div>
        )}

        {/* Footer */}
        <div className="px-4 py-3 bg-gray-50 border-t border-gray-100 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2">
            <Link
              to={`/clients/${tank.client_id}`}
              className="btn-secondary btn-sm text-xs inline-flex items-center gap-1"
            >
              <UserIcon className="w-3.5 h-3.5" />
              <span>Farmer</span>
            </Link>
            {canStartNewCycle && !showNewCycleForm && (
              <button
                type="button"
                onClick={() => setShowNewCycleForm(true)}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 px-3 py-1.5 text-xs font-semibold cursor-pointer transition"
              >
                <ArrowPathIcon className="w-3.5 h-3.5" />
                <span>Start New Cycle</span>
              </button>
            )}
          </div>
          <button type="button" onClick={onClose} className="btn-primary btn-sm px-4 text-xs">
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
