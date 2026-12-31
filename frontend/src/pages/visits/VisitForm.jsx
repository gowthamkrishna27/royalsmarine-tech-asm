import { useState, useEffect, useMemo, useRef } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { visitApi, clientApi } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import toast from 'react-hot-toast';
import Spinner from '../../components/common/Spinner';
import { MapPinIcon, PlusIcon, TrashIcon } from '@heroicons/react/24/outline';
import { getCumulativeFeedFromChart } from '../../constants/abwFeedChart';

const WATER_COLOUR_OPTIONS = [
  'Light Green',
  'Dark Green',
  'Brownish Green',
  'Brown',
  'Clear',
  'Turbid',
  'Golden Brown',
  'Microcystis',
  'Other',
];

const MEDICATION_CATEGORIES = [
  { value: 'probiotics', label: 'Probiotics' },
  { value: 'minerals', label: 'Minerals' },
  { value: 'feed_supplements', label: 'Feed Supplements' },
  { value: 'sanitizers', label: 'Sanitizers' },
  { value: 'toxic_gas_controllers', label: 'Toxic Gas Controllers' },
  { value: 'other', label: 'Other' },
];

const DISEASE_OPTIONS = [
  'White muscle',
  'White gut',
  'Moulting',
  'Cramping',
  'Black gill',
  'Vibriosis',
  'EHP',
  'Hard shell',
  'Soft shell',
  'Black spots',
  'ASDS',
  'WSSV',
  'Loose shell',
];

export default function VisitForm() {
  const { hasRole } = useAuth();
  const isAdmin = hasRole('super_admin', 'admin');
  // ASM (Area Sales Manager) and Technical Executive roles: DOC is auto-calculated only
  const isDocAutoOnly = hasRole('sales_manager', 'sales_executive');
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const isEdit = Boolean(id);
  const [loading, setLoading] = useState(false);
  const [gpsLoading, setGpsLoading] = useState(false);
  const [gpsCoords, setGpsCoords] = useState(null);
  const [secondsLeft, setSecondsLeft] = useState(null);
  const [prevSamplingDateManual, setPrevSamplingDateManual] = useState(false);
  const [prevAbwManual, setPrevAbwManual] = useState(false);

  // 3. Water Quality state
  const [waterQuality, setWaterQuality] = useState({
    date: new Date().toISOString().split('T')[0],
    doc: '',
    salinity: '',
    ph: '',
    alkalinity: '',
    hardness: '',
    ammonia: '',
    nitrite: '',
    dissolved_oxygen: '',
    potassium: '',
    hydrogen_sulphide: '',
    chlorine: '',
    iron: '',
    water_colour: 'Light Green',
  });

  // 4. Feeding Details state
  const [feedingDetails, setFeedingDetails] = useState({
    doc: '',
    date: new Date().toISOString().split('T')[0],
    seed_quantity: '',
    abw: '',
    daily_feed_quantity: '',
    cumulative_feed: '',
    total_biomass: '',
    fcr: '',
    check_tray_feed_quantity: '',
    check_tray_observation_time: '',
    remarks: '',
  });

  // 5. Medication Details state
  const [medications, setMedications] = useState([]);

  const queryClient = useQueryClient();

  // 6. Harvest Details state
  const [partialHarvests, setPartialHarvests] = useState([]);
  const [previousPartialHarvests, setPreviousPartialHarvests] = useState([]);
  const [finalHarvest, setFinalHarvest] = useState({
    date: '',
    doc: '',
    count: '',
    abw: '',
    harvested_quantity: '',
    harvested_biomass: '',
    total_feed: '',
    fcr: '',
  });

  // 7. Disease Details state
  const [diseaseDetails, setDiseaseDetails] = useState({ diseases: [] });

  // 8. Sampling Data state
  const [samplingDetails, setSamplingDetails] = useState({
    present_abw: '',
    count: '',
    doc: '',
    previous_sampling_date: '',
    duration_days: '',
    previous_abw: '',
    growth_increment: '',
    cumulative_feed_consumption: '',
    cumulative_feed_chart: '',
    estimated_survival_pct: '',
    biomass: '',
    estimated_fcr: '',
    remarks: '',
  });

  const { register, handleSubmit, setValue, watch, formState: { errors } } = useForm({
    defaultValues: {
      visit_date: new Date().toISOString().split('T')[0],
      visit_time: new Date().toTimeString().slice(0, 5),
      meeting_type: 'casual',
    }
  });

  const clientId = watch('client_id');
  const visitDate = watch('visit_date');
  const meetingType = watch('meeting_type') || 'casual';

  // Conditional visibility based on meeting/visit type
  const showWaterQuality = meetingType === 'water_quality' || meetingType === 'all';
  const showFeeding = meetingType === 'feeding_details' || meetingType === 'all';
  const showMedication = meetingType === 'medication_details' || meetingType === 'all';
  const showPartialHarvest = meetingType === 'partial_harvest' || meetingType === 'harvest_details' || meetingType === 'all';
  const showFinalHarvest = meetingType === 'final_harvest' || meetingType === 'harvest_details' || meetingType === 'all';
  const showHarvest = showPartialHarvest || showFinalHarvest;
  const showDisease = meetingType === 'disease' || meetingType === 'all';
  const showSampling = meetingType === 'sampling_data';

  // Load clients
  const { data: clients } = useQuery({
    queryKey: ['clients-list'],
    queryFn: () => clientApi.list({ limit: 200, status: 'active' }).then(r => r.data.data),
  });

  // Load selected client's full details (tanks)
  const { data: selectedClient, isLoading: tanksLoading } = useQuery({
    queryKey: ['client', clientId],
    queryFn: () => clientApi.get(clientId).then(r => r.data.data),
    enabled: Boolean(clientId),
  });

  // Load existing visit
  const { data: existingVisit } = useQuery({
    queryKey: ['visit', id],
    queryFn: () => visitApi.get(id).then(r => r.data.data),
    enabled: isEdit,
  });

  useEffect(() => {
    if (existingVisit) {
      Object.entries(existingVisit).forEach(([k, v]) => {
        if (v !== null && k !== 'water_quality' && k !== 'feeding_details' && k !== 'medication_details' && k !== 'harvest_details' && k !== 'sampling_details') {
          setValue(k, v);
        }
      });
      if (existingVisit.latitude && existingVisit.longitude) {
        setGpsCoords({ lat: parseFloat(existingVisit.latitude), lng: parseFloat(existingVisit.longitude) });
      }
      if (existingVisit.water_quality) {
        setWaterQuality(prev => ({ ...prev, ...existingVisit.water_quality }));
      }
      if (existingVisit.feeding_details) {
        setFeedingDetails(prev => ({ ...prev, ...existingVisit.feeding_details }));
      }
      if (existingVisit.medication_details && Array.isArray(existingVisit.medication_details)) {
        setMedications(existingVisit.medication_details);
      }
      if (existingVisit.harvest_details) {
        if (Array.isArray(existingVisit.harvest_details.partial_harvests)) {
          setPartialHarvests(existingVisit.harvest_details.partial_harvests);
        }
        if (existingVisit.harvest_details.final_harvest) {
          const fh = existingVisit.harvest_details.final_harvest;
          const der = existingVisit.harvest_details.derived || {};
          setFinalHarvest(prev => ({
            ...prev,
            ...fh,
            total_feed: fh.total_feed ?? der.total_feed ?? (der.totalFeed ? String(der.totalFeed).replace(/kg/i, '').trim() : '') ?? existingVisit.feeding_details?.cumulative_feed ?? '',
            fcr: fh.fcr ?? der.fcr ?? existingVisit.feeding_details?.fcr ?? '',
          }));
        }
      }
      if (existingVisit.sampling_details) {
        setSamplingDetails(prev => ({ ...prev, ...existingVisit.sampling_details }));
        if (existingVisit.sampling_details.previous_sampling_date) {
          setPrevSamplingDateManual(true);
        }
        if (existingVisit.sampling_details.previous_abw !== undefined && existingVisit.sampling_details.previous_abw !== null && String(existingVisit.sampling_details.previous_abw).trim() !== '') {
          setPrevAbwManual(true);
        }
      }
      if (existingVisit.disease_details) {
        const dd = existingVisit.disease_details;
        const diseases = Array.isArray(dd?.diseases)
          ? dd.diseases
          : Array.isArray(dd)
            ? dd
            : typeof dd?.disease_identification === 'string'
              ? dd.disease_identification.split(',').map(s => s.trim()).filter(Boolean)
              : [];
        setDiseaseDetails({ diseases });
      }
    }
  }, [existingVisit, setValue]);

  // 5-minute countdown timer logic for visits: only editable within 5 minutes of submission
  useEffect(() => {
    if (!isEdit || !existingVisit) return;

    const calcRemaining = () => {
      if (existingVisit.approval_status === 'approved') return 0;
      if (existingVisit.created_at) {
        const createdAt = new Date(existingVisit.created_at).getTime();
        const elapsed = Math.floor((Date.now() - createdAt) / 1000);
        return Math.max(0, 300 - elapsed);
      }
      return existingVisit.edit_time_remaining_seconds ?? 0;
    };

    const initial = calcRemaining();
    setSecondsLeft(initial);

    if (initial <= 0) return;

    const interval = setInterval(() => {
      const remaining = calcRemaining();
      setSecondsLeft(remaining);
      if (remaining <= 0) {
        clearInterval(interval);
      }
    }, 1000);

    return () => clearInterval(interval);
  }, [isEdit, existingVisit]);

  const isLocked = isEdit && !isAdmin;

  // Pre-fill farmer from URL query parameter (e.g. from Map 1-Tap Log Visit)
  const paramClientId = searchParams.get('clientId');
  const paramTank = searchParams.get('tank');

  useEffect(() => {
    if (!isEdit && paramClientId) {
      setValue('client_id', Number(paramClientId) || paramClientId);
    }
  }, [paramClientId, isEdit, setValue]);

  const findTankInPonds = (ponds, tankIdentifier, tankId) => {
    if (!ponds || !ponds.length) return null;
    const sIdent = tankIdentifier !== undefined && tankIdentifier !== null ? String(tankIdentifier).trim().toLowerCase() : '';
    const sId = tankId !== undefined && tankId !== null ? String(tankId).trim() : '';

    return ponds.find(p => {
      if (sId && String(p.id) === sId) return true;
      if (!sIdent) return false;
      const pTank = String(p.tank_number || '').trim().toLowerCase();
      const pName = String(p.pond_name || '').trim().toLowerCase();
      const pId = String(p.id || '').trim().toLowerCase();
      return pTank === sIdent || pName === sIdent || pId === sIdent ||
        (pTank && sIdent === `tank ${pTank}`) ||
        (pTank && `tank ${pTank}` === sIdent);
    });
  };

  const calcDocForDate = (tank, targetDate) => {
    if (!tank) return '';
    const vDateStr = targetDate ? String(targetDate).slice(0, 10) : '';
    const vDate = vDateStr ? new Date(`${vDateStr}T00:00:00Z`) : null;
    if (tank.seed_date && vDate && !Number.isNaN(vDate.getTime())) {
      const sDate = new Date(`${String(tank.seed_date).slice(0, 10)}T00:00:00Z`);
      if (!Number.isNaN(sDate.getTime())) {
        return Math.max(0, Math.floor((vDate.getTime() - sDate.getTime()) / (1000 * 60 * 60 * 24)));
      }
    }
    if (tank.doc !== null && tank.doc !== undefined && tank.doc !== '' && tank.doc_date && vDate && !Number.isNaN(vDate.getTime())) {
      const dDate = new Date(`${String(tank.doc_date).slice(0, 10)}T00:00:00Z`);
      const baseDoc = parseInt(tank.doc, 10);
      if (!Number.isNaN(dDate.getTime()) && Number.isFinite(baseDoc)) {
        return Math.max(0, baseDoc + Math.floor((vDate.getTime() - dDate.getTime()) / (1000 * 60 * 60 * 24)));
      }
    }
    if (tank.doc !== null && tank.doc !== undefined && tank.doc !== '') {
      const baseDoc = parseInt(tank.doc, 10);
      if (Number.isFinite(baseDoc)) return Math.max(0, baseDoc);
    }
    return '';
  };

  const watchedTankNumber = watch('tank_number');
  const watchedTankId = watch('tank_id');

  const selectedTank = useMemo(
    () => findTankInPonds(selectedClient?.ponds, watchedTankNumber || paramTank, watchedTankId),
    [selectedClient, watchedTankNumber, watchedTankId, paramTank]
  );

  const isZeroTankFarmer = Boolean(
    clientId &&
    !tanksLoading &&
    selectedClient &&
    (!selectedClient.ponds || selectedClient.ponds.length === 0)
  );

  const isSelectedTankFinalHarvested = Boolean(
    !isEdit &&
    selectedTank &&
    (selectedTank.has_final_harvest || selectedTank.status === 'harvested')
  );

  useEffect(() => {
    if (!isEdit && isZeroTankFarmer) {
      if (meetingType !== 'conversion_purpose') {
        setValue('meeting_type', 'conversion_purpose');
      }
      if (watchedTankNumber) setValue('tank_number', '');
      if (watchedTankId) setValue('tank_id', '');
    } else if (isSelectedTankFinalHarvested && meetingType !== 'casual') {
      setValue('meeting_type', 'casual');
    }
  }, [isEdit, isZeroTankFarmer, isSelectedTankFinalHarvested, meetingType, watchedTankNumber, watchedTankId, setValue]);

  const totalSeedCount = useMemo(() => {
    if (!selectedTank || selectedTank.stocking_quantity_lakhs === null || selectedTank.stocking_quantity_lakhs === undefined || String(selectedTank.stocking_quantity_lakhs).trim() === '') {
      return null;
    }
    const rawQty = parseFloat(selectedTank.stocking_quantity_lakhs);
    if (!Number.isFinite(rawQty) || rawQty <= 0) return null;
    return rawQty < 1000 ? Math.round(rawQty * 100000) : Math.round(rawQty);
  }, [selectedTank]);

  // Load prior sampling visits for selected farmer to compute Previous Sampling Date, Duration, Previous ABW & Growth
  const { data: priorSamplingVisits } = useQuery({
    queryKey: ['prior-sampling-visits', clientId],
    queryFn: () => visitApi.list({ client_id: clientId, meeting_type: 'sampling_data', limit: 100 }).then(r => r.data.data || []),
    enabled: Boolean(showSampling && clientId),
    staleTime: 30000,
  });

  // Auto-calculate Sampling previous date/ABW/duration/growth, Cumulative Feed (as per chart) = chart value * seed (lakhs),
  // Survival % = (Feed / Chart Feed) * 100, Biomass = (ABW * Total Seed) / 1000, and FCR = Feed Consumption / Biomass
  useEffect(() => {
    if (!showSampling) return;
    const abwVal = parseFloat(samplingDetails.present_abw);

    // Find latest prior sampling visit for the selected tank
    let prevDateStr = '';
    let prevAbwStr = '';
    if (selectedTank) {
      const tankIdStr = selectedTank.id ? String(selectedTank.id) : '';
      const tankNumStr = String(selectedTank.tank_number || selectedTank.pond_name || '').trim().toLowerCase();
      const targetDateStr = visitDate ? String(visitDate).slice(0, 10) : '';
      const matching = (priorSamplingVisits || []).filter(v => {
        if (isEdit && String(v.id) === String(id)) return false;
        const vDate = v.visit_date ? String(v.visit_date).slice(0, 10) : '';
        if (targetDateStr && vDate && vDate > targetDateStr) return false;
        const matchesId = tankIdStr && v.tank_id && String(v.tank_id) === tankIdStr;
        const matchesNum = tankNumStr && v.tank_number && String(v.tank_number).trim().toLowerCase() === tankNumStr;
        return matchesId || matchesNum;
      });
      matching.sort((a, b) => {
        const da = String(a.visit_date || '').slice(0, 10);
        const db = String(b.visit_date || '').slice(0, 10);
        if (da !== db) return db.localeCompare(da);
        return (Number(b.id) || 0) - (Number(a.id) || 0);
      });
      if (matching.length > 0) {
        const latest = matching[0];
        prevDateStr = latest.visit_date ? String(latest.visit_date).slice(0, 10) : '';
        const rawPrevAbw = latest.sampling_details?.present_abw;
        const parsedPrevAbw = rawPrevAbw !== undefined && rawPrevAbw !== null && String(rawPrevAbw).trim() !== ''
          ? parseFloat(rawPrevAbw)
          : 0;
        prevAbwStr = Number.isFinite(parsedPrevAbw) ? String(parsedPrevAbw) : '0';
      } else {
        prevDateStr = selectedTank.seed_date ? String(selectedTank.seed_date).slice(0, 10) : '';
        prevAbwStr = '0';
      }
    }

    let nextPrevDateStr = samplingDetails.previous_sampling_date || '';
    if (!prevSamplingDateManual || !nextPrevDateStr) {
      nextPrevDateStr = prevDateStr;
    }

    let nextDuration = '';
    if (visitDate && nextPrevDateStr) {
      const curD = new Date(`${String(visitDate).slice(0, 10)}T00:00:00Z`);
      const prevD = new Date(`${String(nextPrevDateStr).slice(0, 10)}T00:00:00Z`);
      if (!Number.isNaN(curD.getTime()) && !Number.isNaN(prevD.getTime())) {
        nextDuration = String(Math.max(0, Math.floor((curD.getTime() - prevD.getTime()) / 86400000)));
      }
    }

    let nextPrevAbwStr = samplingDetails.previous_abw ?? '';
    if (!prevAbwManual) {
      nextPrevAbwStr = prevAbwStr;
    }

    const prevAbwVal = nextPrevAbwStr !== '' ? parseFloat(nextPrevAbwStr) : NaN;
    const nextGrowth = (!Number.isNaN(abwVal) && !Number.isNaN(prevAbwVal))
      ? (abwVal - prevAbwVal).toFixed(2)
      : '';

    const partialBiomassSum = previousPartialHarvests.reduce((sum, p) => {
      const b = parseFloat(p?.harvested_biomass || p?.harvested_quantity || p?.biomass || 0);
      return sum + (!Number.isNaN(b) && b > 0 ? b : 0);
    }, 0);

    const baseChartFeed = samplingDetails.present_abw ? getCumulativeFeedFromChart(samplingDetails.present_abw) : '';
    const baseChartFeedVal = baseChartFeed ? parseFloat(baseChartFeed) : null;
    const seedLakhs = totalSeedCount ? totalSeedCount / 100000 : null;
    const rawChartFeedVal = (baseChartFeedVal !== null && !Number.isNaN(baseChartFeedVal))
      ? (seedLakhs ? baseChartFeedVal * seedLakhs : baseChartFeedVal)
      : null;
    const chartFeedVal = rawChartFeedVal !== null
      ? Math.max(0, rawChartFeedVal - partialBiomassSum)
      : null;
    const nextChartFeed = chartFeedVal !== null ? chartFeedVal.toFixed(2) : '';

    const partialSeedSum = previousPartialHarvests.reduce((sum, p) => {
      const explicitSeed = parseFloat(p?.seed_harvested);
      if (!Number.isNaN(explicitSeed) && explicitSeed > 0) return sum + Math.round(explicitSeed);
      const pQty = parseFloat(p?.harvested_quantity || p?.harvested_biomass || p?.biomass || 0);
      const pCnt = parseFloat(p?.count || 0);
      return sum + (!Number.isNaN(pQty) && pQty > 0 && !Number.isNaN(pCnt) && pCnt > 0 ? Math.round(pQty * pCnt) : 0);
    }, 0);
    const liveSeedCount = totalSeedCount ? Math.max(0, totalSeedCount - partialSeedSum) : null;

    const biomassVal = (!Number.isNaN(abwVal) && abwVal > 0 && liveSeedCount !== null)
      ? (liveSeedCount * abwVal) / 1000
      : null;
    const nextBiomass = biomassVal !== null ? biomassVal.toFixed(2) : '';

    const feedVal = parseFloat(samplingDetails.cumulative_feed_consumption);
    const totalSamplingBiomass = biomassVal !== null ? biomassVal + partialBiomassSum : null;
    const nextFcr = (!Number.isNaN(feedVal) && feedVal >= 0 && totalSamplingBiomass !== null && totalSamplingBiomass > 0)
      ? (feedVal / totalSamplingBiomass).toFixed(2)
      : '';

    const nextSurvivalPct = (!Number.isNaN(feedVal) && feedVal >= 0 && chartFeedVal !== null && chartFeedVal > 0)
      ? String(Math.round((feedVal / chartFeedVal) * 100))
      : '';

    setSamplingDetails(prev => {
      if (
        prev.previous_sampling_date === nextPrevDateStr &&
        prev.duration_days === nextDuration &&
        prev.previous_abw === nextPrevAbwStr &&
        prev.growth_increment === nextGrowth &&
        prev.cumulative_feed_chart === nextChartFeed &&
        prev.biomass === nextBiomass &&
        prev.estimated_fcr === nextFcr &&
        prev.estimated_survival_pct === nextSurvivalPct
      ) {
        return prev;
      }
      return {
        ...prev,
        previous_sampling_date: nextPrevDateStr,
        duration_days: nextDuration,
        previous_abw: nextPrevAbwStr,
        growth_increment: nextGrowth,
        cumulative_feed_chart: nextChartFeed,
        biomass: nextBiomass,
        estimated_fcr: nextFcr,
        estimated_survival_pct: nextSurvivalPct,
      };
    });
  }, [showSampling, samplingDetails.present_abw, samplingDetails.cumulative_feed_consumption, samplingDetails.previous_sampling_date, prevSamplingDateManual, samplingDetails.previous_abw, prevAbwManual, totalSeedCount, selectedTank, priorSamplingVisits, previousPartialHarvests, visitDate, isEdit, id]);

  // Sync previous partial harvests & tank details when selectedClient or tank changes
  useEffect(() => {
    if (!selectedClient?.ponds?.length) return;
    const targetTank = watchedTankNumber || watchedTankId || paramTank;
    if (!targetTank) return;

    const foundTank = findTankInPonds(selectedClient.ponds, targetTank, watchedTankId);
    if (foundTank) {
      if (!watchedTankId && foundTank.id) {
        setValue('tank_id', foundTank.id);
      }
      if (!watchedTankNumber) {
        setValue('tank_number', foundTank.tank_number || foundTank.pond_name);
      }

      const autoDoc = calcDocForDate(foundTank, visitDate);
      if (autoDoc !== '') {
        setWaterQuality(prev => ({ ...prev, doc: autoDoc }));
        setFeedingDetails(prev => ({ ...prev, doc: autoDoc }));
        setSamplingDetails(prev => ({ ...prev, doc: autoDoc }));
        setFinalHarvest(prev => {
          const fhDoc = calcDocForDate(foundTank, prev.date || visitDate);
          return fhDoc !== '' ? { ...prev, doc: fhDoc } : prev;
        });
        setPartialHarvests(prev => prev.map(ph => {
          const phDoc = calcDocForDate(foundTank, ph.date || visitDate);
          return phDoc !== '' ? { ...ph, doc: phDoc } : ph;
        }));
      } else {
        setSamplingDetails(prev => ({ ...prev, doc: '' }));
        setFinalHarvest(prev => ({ ...prev, doc: '' }));
      }

      if (foundTank.stocking_quantity_lakhs) {
        setFeedingDetails(prev => prev.seed_quantity ? prev : { ...prev, seed_quantity: foundTank.stocking_quantity_lakhs });
      }

      const prevPartials = (foundTank.partial_harvests || []).filter(
        ph => !isEdit || String(ph.visit_id) !== String(id)
      );
      setPreviousPartialHarvests(prevPartials);

      if (foundTank.total_feed !== undefined && foundTank.total_feed !== null && foundTank.total_feed > 0) {
        const feedStr = String(foundTank.total_feed);
        setFeedingDetails(prev => ({
          ...prev,
          cumulative_feed: prev.cumulative_feed || feedStr
        }));
        setFinalHarvest(prev => ({
          ...prev,
          total_feed: prev.total_feed || feedStr
        }));
      }
      if (foundTank.fcr) {
        const fcrStr = String(foundTank.fcr);
        setFeedingDetails(prev => ({ ...prev, fcr: prev.fcr || fcrStr }));
        setFinalHarvest(prev => ({ ...prev, fcr: prev.fcr || fcrStr }));
      }
    }
  }, [selectedClient, watchedTankNumber, watchedTankId, paramTank, isEdit, id, setValue, visitDate]);

  // Handle Tank selection and auto-calculate DOC & Seed Qty
  const handleTankSelection = (chosenTankNum) => {
    setValue('tank_number', chosenTankNum, { shouldDirty: true, shouldValidate: true });
    setPrevSamplingDateManual(false);
    setPrevAbwManual(false);

    const foundTank = findTankInPonds(selectedClient?.ponds, chosenTankNum);

    if (foundTank) {
      setValue('tank_id', foundTank.id, { shouldDirty: true });

      const autoDoc = calcDocForDate(foundTank, visitDate);
      const fallbackPrevDate = foundTank.seed_date ? String(foundTank.seed_date).slice(0, 10) : '';
      if (autoDoc !== '') {
        setWaterQuality(prev => ({ ...prev, doc: autoDoc }));
        setFeedingDetails(prev => ({ ...prev, doc: autoDoc }));
        setSamplingDetails(prev => ({ ...prev, doc: autoDoc, previous_sampling_date: fallbackPrevDate }));
        setFinalHarvest(prev => {
          const fhDoc = calcDocForDate(foundTank, prev.date || visitDate);
          return fhDoc !== '' ? { ...prev, doc: fhDoc } : prev;
        });
        setPartialHarvests(prev => prev.map(ph => {
          const phDoc = calcDocForDate(foundTank, ph.date || visitDate);
          return phDoc !== '' ? { ...ph, doc: phDoc } : ph;
        }));
      } else {
        setWaterQuality(prev => ({ ...prev, doc: '' }));
        setFeedingDetails(prev => ({ ...prev, doc: '' }));
        setSamplingDetails(prev => ({ ...prev, doc: '', previous_sampling_date: fallbackPrevDate }));
        setFinalHarvest(prev => ({ ...prev, doc: '' }));
      }

      if (foundTank.stocking_quantity_lakhs) {
        setFeedingDetails(prev => ({ ...prev, seed_quantity: foundTank.stocking_quantity_lakhs }));
      }

      // Load previous partial harvests from this tank (read-only history)
      const prevPartials = (foundTank.partial_harvests || []).filter(
        ph => !isEdit || String(ph.visit_id) !== String(id)
      );
      setPreviousPartialHarvests(prevPartials);

      // Auto-populate cumulative feed from tank history if available
      if (foundTank.total_feed !== undefined && foundTank.total_feed !== null && foundTank.total_feed > 0) {
        const feedStr = String(foundTank.total_feed);
        setFeedingDetails(prev => ({
          ...prev,
          cumulative_feed: prev.cumulative_feed || feedStr
        }));
        setFinalHarvest(prev => ({
          ...prev,
          total_feed: prev.total_feed || feedStr
        }));
      }
      if (foundTank.fcr) {
        const fcrStr = String(foundTank.fcr);
        setFeedingDetails(prev => ({ ...prev, fcr: prev.fcr || fcrStr }));
        setFinalHarvest(prev => ({ ...prev, fcr: prev.fcr || fcrStr }));
      }
    } else {
      setValue('tank_id', null, { shouldDirty: true });
      setPreviousPartialHarvests([]);
    }
  };

  // Reset tank when farmer changes (skip initial/edit hydration)
  const prevClientIdRef = useRef(clientId);
  useEffect(() => {
    if (prevClientIdRef.current && String(prevClientIdRef.current) !== String(clientId)) {
      if (!isEdit) {
        setValue('tank_number', '');
        setValue('tank_id', null);
        setPreviousPartialHarvests([]);
        setPrevSamplingDateManual(false);
        setPrevAbwManual(false);
        setSamplingDetails(prev => ({ ...prev, previous_sampling_date: '', duration_days: '', previous_abw: '', growth_increment: '' }));
      }
    }
    prevClientIdRef.current = clientId;
  }, [clientId, isEdit, setValue]);

  // Auto-seed first new partial harvest ONLY when meeting_type is specifically 'partial_harvest'
  useEffect(() => {
    if (meetingType === 'partial_harvest' && !isEdit && partialHarvests.length === 0) {
      setPartialHarvests([
        {
          harvest_no: previousPartialHarvests.length + 1,
          date: visitDate || new Date().toISOString().split('T')[0],
          doc: waterQuality.doc || '',
          count: '',
          abw: '',
          harvested_quantity: '',
          harvested_biomass: '',
          remarks: '',
        }
      ]);
    }
  }, [meetingType, isEdit, previousPartialHarvests.length, visitDate, waterQuality.doc]);

  // Keep harvest_no aligned when previous harvests change
  useEffect(() => {
    if (!isEdit && partialHarvests.length > 0) {
      setPartialHarvests(prev => prev.map((item, idx) => ({
        ...item,
        harvest_no: previousPartialHarvests.length + idx + 1,
      })));
    }
  }, [previousPartialHarvests.length, isEdit]);

  // Auto calculate FCR and sync biomass & feed
  useEffect(() => {
    const allHarvests = [...previousPartialHarvests, ...partialHarvests];
    const finalBiomass = parseFloat(finalHarvest.harvested_biomass || finalHarvest.harvested_quantity) || 0;
    let totalHarvestBiomass = 0;
    allHarvests.forEach(p => {
      const b = parseFloat(p.harvested_biomass || p.harvested_quantity);
      if (!isNaN(b) && b > 0) totalHarvestBiomass += b;
    });
    totalHarvestBiomass += finalBiomass;

    const effectiveBiomass = totalHarvestBiomass > 0 ? totalHarvestBiomass : (parseFloat(feedingDetails.total_biomass) || 0);
    const effectiveFeed = parseFloat(finalHarvest.total_feed || feedingDetails.cumulative_feed) || 0;

    if (effectiveBiomass > 0 && String(feedingDetails.total_biomass) !== String(effectiveBiomass)) {
      setFeedingDetails(prev => ({ ...prev, total_biomass: String(effectiveBiomass) }));
    }

    if (effectiveFeed > 0 && effectiveBiomass > 0) {
      const calculatedFcr = (effectiveFeed / effectiveBiomass).toFixed(2);
      if (calculatedFcr !== feedingDetails.fcr) {
        setFeedingDetails(prev => ({ ...prev, fcr: calculatedFcr }));
      }
    }

    if (effectiveFeed > 0 && finalBiomass > 0) {
      const finalOnlyFcr = (effectiveFeed / finalBiomass).toFixed(2);
      if (finalOnlyFcr !== finalHarvest.fcr) {
        setFinalHarvest(prev => prev.fcr === finalOnlyFcr ? prev : { ...prev, fcr: finalOnlyFcr });
      }
    }
  }, [previousPartialHarvests, partialHarvests, finalHarvest.harvested_biomass, finalHarvest.harvested_quantity, finalHarvest.total_feed, feedingDetails.cumulative_feed]);

  // Auto-calculate Feeding Details Total Biomass = (Current live seed * current ABW) / 1000
  useEffect(() => {
    if (meetingType !== 'feeding_details') return;
    const rawSeed = (feedingDetails.seed_quantity !== '' && feedingDetails.seed_quantity !== null && feedingDetails.seed_quantity !== undefined)
      ? parseFloat(feedingDetails.seed_quantity)
      : (selectedTank?.stocking_quantity_lakhs !== undefined && selectedTank?.stocking_quantity_lakhs !== null && String(selectedTank.stocking_quantity_lakhs).trim() !== ''
        ? parseFloat(selectedTank.stocking_quantity_lakhs)
        : NaN);
    const baseSeedCount = (Number.isFinite(rawSeed) && rawSeed > 0)
      ? (rawSeed < 1000 ? Math.round(rawSeed * 100000) : Math.round(rawSeed))
      : null;

    const partialSeedSum = previousPartialHarvests.reduce((sum, p) => {
      const explicitSeed = parseFloat(p?.seed_harvested);
      if (!Number.isNaN(explicitSeed) && explicitSeed > 0) return sum + Math.round(explicitSeed);
      const pQty = parseFloat(p?.harvested_quantity || p?.harvested_biomass || p?.biomass || 0);
      const pCnt = parseFloat(p?.count || 0);
      return sum + (!Number.isNaN(pQty) && pQty > 0 && !Number.isNaN(pCnt) && pCnt > 0 ? Math.round(pQty * pCnt) : 0);
    }, 0);
    const currentSeedCount = baseSeedCount !== null ? Math.max(0, baseSeedCount - partialSeedSum) : null;

    const abwVal = parseFloat(feedingDetails.abw);
    const biomassVal = (currentSeedCount !== null && Number.isFinite(abwVal) && abwVal > 0)
      ? (currentSeedCount * abwVal) / 1000
      : null;
    const nextBiomass = biomassVal !== null ? biomassVal.toFixed(2) : '';

    const feedVal = parseFloat(feedingDetails.cumulative_feed);
    const nextFcr = (Number.isFinite(feedVal) && feedVal > 0 && biomassVal !== null && biomassVal > 0)
      ? (feedVal / biomassVal).toFixed(2)
      : '';

    setFeedingDetails((prev) => {
      if (String(prev.total_biomass ?? '') === nextBiomass && String(prev.fcr ?? '') === nextFcr) {
        return prev;
      }
      return {
        ...prev,
        total_biomass: nextBiomass,
        fcr: nextFcr,
      };
    });
  }, [meetingType, feedingDetails.seed_quantity, feedingDetails.abw, feedingDetails.cumulative_feed, selectedTank, previousPartialHarvests]);

  // Medication handlers
  const addMedication = () => {
    if (isLocked) return;
    setMedications(prev => [
      ...prev,
      {
        id: Date.now(),
        treatment_type: 'preventive',
        category: 'probiotics',
        product_name: '',
        dosage: '',
        disease_identification: '',
        remarks: '',
      }
    ]);
  };

  const updateMedication = (index, field, value) => {
    if (isLocked) return;
    setMedications(prev => {
      const copy = [...prev];
      copy[index] = { ...copy[index], [field]: value };
      return copy;
    });
  };

  const removeMedication = (index) => {
    if (isLocked) return;
    setMedications(prev => prev.filter((_, i) => i !== index));
  };

  // Harvest handlers
  const addPartialHarvest = () => {
    if (typeof isLocked !== 'undefined' && isLocked) return;
    setPartialHarvests(prev => [
      ...prev,
      {
        harvest_no: previousPartialHarvests.length + prev.length + 1,
        date: visitDate || new Date().toISOString().split('T')[0],
        doc: waterQuality.doc || '',
        count: '',
        abw: '',
        harvested_quantity: '',
        harvested_biomass: '',
        remarks: '',
      }
    ]);
  };

  const updatePartialHarvest = (index, field, value) => {
    setPartialHarvests(prev => {
      const copy = [...prev];
      const updated = { ...copy[index], [field]: value };

      if (field === 'count') {
        const countVal = parseFloat(value);
        if (!isNaN(countVal) && countVal > 0) {
          updated.abw = (1000 / countVal).toFixed(2);
        } else {
          updated.abw = '';
        }
      }

      // In partial harvest, quantity is entered in kg, so biomass is synchronized in kg
      if (field === 'harvested_quantity') {
        updated.harvested_biomass = value;
      } else if (field === 'harvested_biomass') {
        updated.harvested_quantity = value;
      }

      copy[index] = updated;
      return copy;
    });
  };

  const removePartialHarvest = (index) => {
    if (typeof isLocked !== 'undefined' && isLocked) return;
    setPartialHarvests(prev => {
      const filtered = prev.filter((_, i) => i !== index);
      return filtered.map((item, idx) => ({
        ...item,
        harvest_no: previousPartialHarvests.length + idx + 1,
      }));
    });
  };

  const updateFinalHarvest = (field, value) => {
    if (typeof isLocked !== 'undefined' && isLocked) return;
    setFinalHarvest(prev => {
      const updated = { ...prev, [field]: value };
      if (field === 'count') {
        const countVal = parseFloat(value);
        if (!isNaN(countVal) && countVal > 0) {
          updated.abw = (1000 / countVal).toFixed(2);
        } else {
          updated.abw = '';
        }
      }
      if (field === 'harvested_quantity') {
        updated.harvested_biomass = value;
      } else if (field === 'harvested_biomass') {
        updated.harvested_quantity = value;
      }

      if (field === 'total_feed') {
        setFeedingDetails(fd => ({ ...fd, cumulative_feed: value }));
        const feedVal = parseFloat(value);
        const biomassVal = parseFloat(updated.harvested_biomass || updated.harvested_quantity);
        if (!isNaN(feedVal) && !isNaN(biomassVal) && biomassVal > 0) {
          updated.fcr = (feedVal / biomassVal).toFixed(2);
        }
      }

      if (field === 'fcr') {
        const fcrVal = parseFloat(value);
        const biomassVal = parseFloat(updated.harvested_biomass || updated.harvested_quantity);
        if (!isNaN(fcrVal) && !isNaN(biomassVal) && biomassVal > 0) {
          const calcFeed = (fcrVal * biomassVal).toFixed(1);
          updated.total_feed = calcFeed;
          setFeedingDetails(fd => ({ ...fd, cumulative_feed: calcFeed }));
        }
      }

      if ((field === 'harvested_quantity' || field === 'harvested_biomass') && value) {
        const biomassVal = parseFloat(value);
        const feedVal = parseFloat(updated.total_feed || feedingDetails.cumulative_feed);
        if (!isNaN(biomassVal) && biomassVal > 0 && !isNaN(feedVal) && feedVal > 0) {
          updated.fcr = (feedVal / biomassVal).toFixed(2);
        }
      }

      return updated;
    });
  };

  // Harvest summary derived
  const harvestDerived = useMemo(() => {
    const allHarvests = [...previousPartialHarvests, ...partialHarvests];
    const finalBiomass = parseFloat(finalHarvest.harvested_biomass || finalHarvest.harvested_quantity) || 0;

    let totalBiomassVal = 0;
    allHarvests.forEach(p => {
      const b = parseFloat(p.harvested_biomass || p.harvested_quantity);
      if (!isNaN(b) && b > 0) totalBiomassVal += b;
    });
    totalBiomassVal += finalBiomass;

    const totalFeedVal = parseFloat(finalHarvest.total_feed || feedingDetails.cumulative_feed) || 0;

    // FCR: strictly Total Feed / Total Harvest Biomass (or Final Biomass)
    const effectiveBiomass = totalBiomassVal > 0 ? totalBiomassVal : finalBiomass;
    const finalFcr = (totalFeedVal > 0 && effectiveBiomass > 0)
      ? (totalFeedVal / effectiveBiomass).toFixed(2)
      : (finalHarvest.fcr && !isNaN(parseFloat(finalHarvest.fcr)) ? parseFloat(finalHarvest.fcr).toFixed(2) : '—');

    // Total Count: strictly count of the final harvest
    const finalCount = (finalHarvest.count !== undefined && finalHarvest.count !== null && String(finalHarvest.count).trim() !== '')
      ? String(finalHarvest.count)
      : '—';

    // Harvested seed: Total Biomass * Total Count
    const countVal = parseFloat(finalHarvest.count);
    const harvestedSeedVal = (totalBiomassVal > 0 && !isNaN(countVal) && countVal > 0)
      ? Math.round(totalBiomassVal * countVal)
      : null;

    // Survival rate: ((Total Biomass * Total Count) / Seed Stocked) * 100
    let survivalPct = '—';
    const seedQtyLakhs = parseFloat(feedingDetails.seed_quantity);
    if (!isNaN(seedQtyLakhs) && seedQtyLakhs > 0 && harvestedSeedVal !== null) {
      const totalSeedPieces = seedQtyLakhs < 1000 ? seedQtyLakhs * 100000 : seedQtyLakhs;
      const survivalVal = (harvestedSeedVal / totalSeedPieces) * 100;
      survivalPct = `${survivalVal.toFixed(1)}%`;
    }

    return {
      fcr: finalFcr,
      totalCount: finalCount,
      harvestedSeed: harvestedSeedVal !== null ? harvestedSeedVal.toLocaleString() : '—',
      avgBiomass: totalBiomassVal > 0 ? totalBiomassVal.toFixed(1) : '—',
      totalBiomass: totalBiomassVal > 0 ? totalBiomassVal.toFixed(1) : '—',
      total_biomass: totalBiomassVal > 0 ? totalBiomassVal.toFixed(1) : '—',
      totalFeed: totalFeedVal > 0 ? `${totalFeedVal.toFixed(1)} kg` : '—',
      total_feed: totalFeedVal > 0 ? totalFeedVal.toFixed(1) : '—',
      survival: survivalPct,
      survival_percentage: survivalPct,
    };
  }, [previousPartialHarvests, partialHarvests, finalHarvest, feedingDetails.cumulative_feed, feedingDetails.seed_quantity]);

  // GPS Capture helper
  const captureGPS = async () => {
    setGpsLoading(true);
    try {
      const { gpsService } = await import('../../services/gpsService');
      const pos = await gpsService.getCurrentCoordinates();
      const coords = { lat: pos.lat, lng: pos.lng };
      setGpsCoords(coords);
      setValue('latitude', coords.lat);
      setValue('longitude', coords.lng);
      setValue('gps_captured_at', pos.timestamp);

      gpsService.reverseGeocode(coords.lat, coords.lng).then(addr => {
        setValue('gps_address', addr);
      }).catch(() => { });

      return coords;
    } catch (err) {
      console.warn('GPS auto-capture:', err?.message || err);
      return null;
    } finally {
      setGpsLoading(false);
    }
  };

  // Silently initiate background GPS capture on load for new visits
  useEffect(() => {
    if (!isEdit && !gpsCoords) {
      captureGPS();
    }
  }, []);

  const onSubmit = async (data) => {
    if (isEdit && isLocked) {
      toast.error('The 5-minute update window has expired. This visit cannot be modified.');
      return;
    }
    setLoading(true);

    if (!isEdit && isZeroTankFarmer && meetingType !== 'conversion_purpose') {
      toast.error('Farmers with 0 tanks can only log a Conversion Purpose visit.');
      setLoading(false);
      return;
    }

    if (isSelectedTankFinalHarvested && meetingType !== 'casual') {
      toast.error('This tank has already completed its Final Harvest. Only a Casual Visit can be logged on this tank.');
      setLoading(false);
      return;
    }

    // Filter active partial harvests that actually have input entered
    const activePartialHarvests = partialHarvests.filter(ph => {
      return ph && (
        String(ph.count || '').trim() !== '' ||
        String(ph.harvested_quantity || '').trim() !== '' ||
        String(ph.harvested_biomass || '').trim() !== '' ||
        String(ph.abw || '').trim() !== '' ||
        String(ph.remarks || '').trim() !== ''
      );
    });

    const hasFinalInput = Boolean(
      finalHarvest.count || finalHarvest.date || finalHarvest.abw ||
      finalHarvest.harvested_quantity || finalHarvest.harvested_biomass ||
      finalHarvest.total_feed || finalHarvest.fcr
    );

    // Harvest details validations (separated for partial_harvest, final_harvest, and harvest_details)
    if (meetingType === 'partial_harvest') {
      if (activePartialHarvests.length === 0) {
        toast.error('Please add at least one partial harvest entry with Count');
        setLoading(false);
        return;
      }
      for (let i = 0; i < activePartialHarvests.length; i++) {
        const ph = activePartialHarvests[i];
        if (!ph.count || String(ph.count).trim() === '') {
          toast.error(`Count is mandatory for Partial Harvest #${ph.harvest_no || (previousPartialHarvests.length + i + 1)}`);
          setLoading(false);
          return;
        }
      }
    } else if (meetingType === 'final_harvest') {
      if (!finalHarvest.count || String(finalHarvest.count).trim() === '') {
        toast.error('Count is mandatory for Final Harvest');
        setLoading(false);
        return;
      }
    } else if (showHarvest) {
      if (activePartialHarvests.length === 0 && !hasFinalInput) {
        toast.error('Please enter harvest details with a mandatory Count');
        setLoading(false);
        return;
      }
      for (let i = 0; i < activePartialHarvests.length; i++) {
        const ph = activePartialHarvests[i];
        if (!ph.count || String(ph.count).trim() === '') {
          toast.error(`Count is mandatory for Partial Harvest #${ph.harvest_no || (previousPartialHarvests.length + i + 1)}`);
          setLoading(false);
          return;
        }
      }
      if (hasFinalInput || activePartialHarvests.length === 0) {
        if (!finalHarvest.count || String(finalHarvest.count).trim() === '') {
          toast.error('Count is mandatory for Final Harvest');
          setLoading(false);
          return;
        }
      }
    }

    // Auto-capture GPS if not already present
    let activeCoords = gpsCoords;
    if (!activeCoords) {
      try {
        activeCoords = await captureGPS();
      } catch {
        activeCoords = null;
      }
    }

    const payload = {
      ...data,
      latitude: activeCoords?.lat || data.latitude || null,
      longitude: activeCoords?.lng || data.longitude || null,
      gps_captured_at: data.gps_captured_at || (activeCoords ? new Date().toISOString() : null),
      gps_denied_reason: activeCoords ? null : (data.gps_denied_reason || 'Location unavailable'),
      water_quality: showWaterQuality ? waterQuality : null,
      feeding_details: showFeeding ? feedingDetails : (showFinalHarvest && (finalHarvest.total_feed || finalHarvest.fcr || feedingDetails.cumulative_feed) ? {
        ...feedingDetails,
        cumulative_feed: finalHarvest.total_feed || feedingDetails.cumulative_feed || '',
        total_feed: finalHarvest.total_feed || feedingDetails.cumulative_feed || '',
        fcr: finalHarvest.fcr || feedingDetails.fcr || (harvestDerived.fcr !== '—' ? harvestDerived.fcr : ''),
        total_biomass: harvestDerived.totalBiomass !== '—' ? harvestDerived.totalBiomass : (finalHarvest.harvested_biomass || ''),
      } : null),
      medication_details: showMedication ? medications : null,
      disease_details: showDisease ? diseaseDetails : null,
      sampling_details: showSampling ? samplingDetails : null,
      remarks: showSampling ? (samplingDetails.remarks || null) : data.remarks,
      harvest_details: showHarvest ? {
        partial_harvests: (meetingType !== 'final_harvest' && activePartialHarvests.length > 0)
          ? activePartialHarvests.map((ph, idx) => ({
              ...ph,
              harvest_no: ph.harvest_no || (previousPartialHarvests.length + idx + 1),
            }))
          : [],
        final_harvest: (meetingType !== 'partial_harvest' && (hasFinalInput || finalHarvest.count)) ? {
          ...finalHarvest,
          total_feed: finalHarvest.total_feed || (harvestDerived.totalFeed !== '—' ? String(harvestDerived.totalFeed).replace(/kg/i, '').trim() : '') || feedingDetails.cumulative_feed || '',
          fcr: finalHarvest.fcr || (harvestDerived.fcr !== '—' ? harvestDerived.fcr : '') || feedingDetails.fcr || '',
          total_biomass: harvestDerived.totalBiomass !== '—' ? harvestDerived.totalBiomass : (finalHarvest.harvested_biomass || ''),
          survival_rate: harvestDerived.survival !== '—' ? String(harvestDerived.survival).replace('%', '').trim() : '',
        } : null,
        derived: harvestDerived,
      } : null,
    };

    try {
      if (isEdit) {
        await visitApi.update(id, payload);
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ['client'] }),
          queryClient.invalidateQueries({ queryKey: ['clients-list'] }),
          queryClient.invalidateQueries({ queryKey: ['visits'] }),
          queryClient.invalidateQueries({ queryKey: ['harvested-tanks'] }),
          queryClient.invalidateQueries({ queryKey: ['fcr-tanks'] }),
        ]);
        toast.success('Visit updated successfully');
      } else {
        const res = await visitApi.create(payload);
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ['client'] }),
          queryClient.invalidateQueries({ queryKey: ['clients-list'] }),
          queryClient.invalidateQueries({ queryKey: ['visits'] }),
          queryClient.invalidateQueries({ queryKey: ['harvested-tanks'] }),
          queryClient.invalidateQueries({ queryKey: ['fcr-tanks'] }),
        ]);
        toast.success('Visit logged successfully');
        navigate(`/visits/${res.data.data.id}`);
        return;
      }
      navigate(`/visits/${id}`);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to save visit');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-4">
      <div className="page-header">
        <h1 className="page-title">{isEdit ? (isLocked ? 'Visit Details' : 'Edit Visit') : 'Log Visit'}</h1>
      </div>

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        <fieldset disabled={isLocked} className="space-y-4 border-0 p-0 m-0 min-w-0">
          {/* Visit Details */}
          <div className="card">
            <div className="card-header py-2.5 px-4"><h3 className="font-semibold text-gray-900 text-sm">Visit Details</h3></div>
            <div className="card-body p-4 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <label className="label text-[11px] mb-1">Date <span className="text-red-500">*</span></label>
                  <input type="date" {...register('visit_date', { required: true })} className="input text-xs py-1" />
                </div>
                <div>
                  <label className="label text-[11px] mb-1">Time <span className="text-red-500">*</span></label>
                  <input type="time" {...register('visit_time', { required: true })} className="input text-xs py-1" />
                </div>
                <div>
                  <label className="label text-[11px] mb-1">Farmer <span className="text-red-500">*</span></label>
                  <select {...register('client_id', { required: 'Farmer required' })} className={`input text-xs py-1 ${errors.client_id ? 'input-error' : ''}`}>
                    <option value="">Select farmer...</option>
                    {clients?.map(c => <option key={c.id} value={c.id}>{c.company_name} — {c.city || c.area || ''}</option>)}
                  </select>
                  {errors.client_id && <p className="form-error">{errors.client_id.message}</p>}
                </div>
                <div>
                  <label className="label text-[11px] mb-1">
                    Tank / Pond {!isZeroTankFarmer && <span className="text-red-500">*</span>}
                  </label>
                  <select
                    {...register('tank_number', {
                      required: (!isEdit && isZeroTankFarmer) ? false : 'Tank / Pond selection is required',
                    })}
                    onChange={(e) => handleTankSelection(e.target.value)}
                    disabled={!clientId || (!isEdit && isZeroTankFarmer)}
                    className={`input text-xs py-1 ${errors.tank_number ? 'input-error' : ''}`}
                  >
                    <option value="">
                      {!clientId
                        ? 'Select farmer first'
                        : tanksLoading
                          ? 'Loading tanks...'
                          : selectedClient?.ponds?.length
                            ? 'Select tank...'
                            : 'No tanks found for this farmer'}
                    </option>
                    {selectedClient?.ponds?.map(p => {
                      const isFinalHarvested = Boolean(p.has_final_harvest || p.status === 'harvested');
                      return (
                        <option
                          key={p.id}
                          value={p.tank_number || p.pond_name}
                        >
                          {p.tank_number || p.pond_name}{p.area_acres ? ` (${p.area_acres} ac)` : ''}{p.location ? ` — ${p.location}` : ''}{isFinalHarvested ? ' (Final Harvested)' : ''}
                        </option>
                      );
                    })}
                  </select>
                  {errors.tank_number && <p className="form-error">{errors.tank_number.message}</p>}
                </div>
              </div>

              {/* Meeting Type & GPS Row */}
              <div className="pt-2 border-t border-gray-100 flex flex-wrap items-center justify-between gap-3">
                <div className="w-full sm:w-80">
                  <label className="label text-[11px] mb-1">Meeting / Visit Type</label>
                  <select {...register('meeting_type')} className="input text-xs py-1">
                    {isZeroTankFarmer ? (
                      <option value="conversion_purpose">Conversion Purpose</option>
                    ) : (
                      <option value="casual">Casual Visit</option>
                    )}
                    {!isZeroTankFarmer && !isSelectedTankFinalHarvested && (
                      <>
                        <option value="water_quality">Water Quality</option>
                        <option value="feeding_details">Feeding Details</option>
                        <option value="medication_details">Medication & Treatments</option>
                        <option value="disease">Disease</option>
                        <option value="partial_harvest">Partial Harvest</option>
                        <option value="final_harvest">Final Harvest</option>
                        <option value="harvest_details">Harvest Details</option>
                        <option value="sampling_data">Sampling Data</option>
                      </>
                    )}
                  </select>
                  {isZeroTankFarmer && (
                    <p className="text-[10px] text-amber-700 mt-1">Only Conversion Purpose is available for farmers with 0 tanks.</p>
                  )}
                  {!isZeroTankFarmer && isSelectedTankFinalHarvested && (
                    <p className="text-[10px] text-amber-700 mt-1">Only Casual Visit is available for tanks that have completed Final Harvest.</p>
                  )}
                </div>

                {/* Automatic GPS Indicator */}
                <div className="flex items-center gap-1.5 self-end text-xs text-gray-500">
                  <MapPinIcon className="w-3.5 h-3.5 text-gray-400" />
                  {gpsCoords ? (
                    <span className="font-mono text-gray-600">
                      {gpsCoords.lat.toFixed(4)}, {gpsCoords.lng.toFixed(4)} ✓
                    </span>
                  ) : (
                    <span className="text-gray-400">
                      {gpsLoading ? 'Acquiring GPS...' : 'Auto-captured on submit'}
                    </span>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Water Quality (Only displays when selected) */}
          {showWaterQuality && (
            <div className="card">
              <div className="card-header py-2.5 px-4"><h3 className="font-semibold text-gray-900 text-sm">Water Quality</h3></div>
              <div className="card-body p-4 grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
                <div>
                  <label className="label text-[11px] mb-1">Test Date</label>
                  <input
                    type="date"
                    value={waterQuality.date || ''}
                    onChange={e => setWaterQuality(p => ({ ...p, date: e.target.value }))}
                    className="input text-xs py-1"
                  />
                </div>
                <div>
                  <label className="label text-[11px] mb-1">DOC</label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={waterQuality.doc !== '' && waterQuality.doc !== null && waterQuality.doc !== undefined ? String(waterQuality.doc) : ''}
                    onChange={e => setWaterQuality(p => ({ ...p, doc: e.target.value }))}
                    placeholder={watchedTankNumber ? 'Enter DOC' : 'Select farmer & tank'}
                    className="input text-xs py-1 font-mono"
                  />
                </div>
                <div>
                  <label className="label text-[11px] mb-1">Salinity (ppt)</label>
                  <input
                    type="number"
                    step="0.1"
                    value={waterQuality.salinity ?? ''}
                    onChange={e => setWaterQuality(p => ({ ...p, salinity: e.target.value }))}
                    placeholder="ppt"
                    className="input text-xs py-1"
                  />
                </div>
                <div>
                  <label className="label text-[11px] mb-1">pH</label>
                  <input
                    type="number"
                    step="0.01"
                    value={waterQuality.ph ?? ''}
                    onChange={e => setWaterQuality(p => ({ ...p, ph: e.target.value }))}
                    placeholder="pH"
                    className="input text-xs py-1"
                  />
                </div>
                <div>
                  <label className="label text-[11px] mb-1">Alkalinity (ppm)</label>
                  <input
                    type="number"
                    value={waterQuality.alkalinity ?? ''}
                    onChange={e => setWaterQuality(p => ({ ...p, alkalinity: e.target.value }))}
                    placeholder="ppm"
                    className="input text-xs py-1"
                  />
                </div>
                <div>
                  <label className="label text-[11px] mb-1">Hardness (ppm)</label>
                  <input
                    type="number"
                    value={waterQuality.hardness ?? ''}
                    onChange={e => setWaterQuality(p => ({ ...p, hardness: e.target.value }))}
                    placeholder="ppm"
                    className="input text-xs py-1"
                  />
                </div>
                <div>
                  <label className="label text-[11px] mb-1">Ammonia (ppm)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={waterQuality.ammonia ?? ''}
                    onChange={e => setWaterQuality(p => ({ ...p, ammonia: e.target.value }))}
                    placeholder="ppm"
                    className="input text-xs py-1"
                  />
                </div>
                <div>
                  <label className="label text-[11px] mb-1">Nitrite (ppm)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={waterQuality.nitrite ?? ''}
                    onChange={e => setWaterQuality(p => ({ ...p, nitrite: e.target.value }))}
                    placeholder="ppm"
                    className="input text-xs py-1"
                  />
                </div>
                <div>
                  <label className="label text-[11px] mb-1">DO (ppm)</label>
                  <input
                    type="number"
                    step="0.1"
                    value={waterQuality.dissolved_oxygen ?? ''}
                    onChange={e => setWaterQuality(p => ({ ...p, dissolved_oxygen: e.target.value }))}
                    placeholder="ppm"
                    className="input text-xs py-1"
                  />
                </div>
                <div>
                  <label className="label text-[11px] mb-1">Potassium (K)</label>
                  <input
                    type="number"
                    step="0.1"
                    value={waterQuality.potassium ?? ''}
                    onChange={e => setWaterQuality(p => ({ ...p, potassium: e.target.value }))}
                    placeholder="ppm"
                    className="input text-xs py-1"
                  />
                </div>
                <div>
                  <label className="label text-[11px] mb-1">H₂S (ppm)</label>
                  <input
                    type="number"
                    step="0.001"
                    value={waterQuality.hydrogen_sulphide ?? ''}
                    onChange={e => setWaterQuality(p => ({ ...p, hydrogen_sulphide: e.target.value }))}
                    placeholder="ppm"
                    className="input text-xs py-1"
                  />
                </div>
                <div>
                  <label className="label text-[11px] mb-1">Chlorine (Cl)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={waterQuality.chlorine ?? ''}
                    onChange={e => setWaterQuality(p => ({ ...p, chlorine: e.target.value }))}
                    placeholder="ppm"
                    className="input text-xs py-1"
                  />
                </div>
                <div>
                  <label className="label text-[11px] mb-1">Iron (Fe)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={waterQuality.iron ?? ''}
                    onChange={e => setWaterQuality(p => ({ ...p, iron: e.target.value }))}
                    placeholder="ppm"
                    className="input text-xs py-1"
                  />
                </div>
                <div>
                  <label className="label text-[11px] mb-1">Water Colour</label>
                  <select
                    value={waterQuality.water_colour || 'Light Green'}
                    onChange={e => setWaterQuality(p => ({ ...p, water_colour: e.target.value }))}
                    className="input text-xs py-1"
                  >
                    {WATER_COLOUR_OPTIONS.map(opt => <option key={opt} value={opt}>{opt}</option>)}
                  </select>
                </div>
              </div>
            </div>
          )}

          {/* Feeding Details (Only displays when selected) */}
          {showFeeding && (
            <div className="card">
              <div className="card-header py-2.5 px-4"><h3 className="font-semibold text-gray-900 text-sm">Feeding Details</h3></div>
              <div className="card-body p-4 grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 gap-2.5">
                <div>
                  <label className="label text-[11px] mb-1">DOC</label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={feedingDetails.doc !== '' && feedingDetails.doc !== null && feedingDetails.doc !== undefined ? String(feedingDetails.doc) : ''}
                    onChange={e => setFeedingDetails(p => ({ ...p, doc: e.target.value }))}
                    placeholder={watchedTankNumber ? 'Enter DOC' : 'Select farmer & tank'}
                    className="input text-xs py-1 font-mono"
                  />
                </div>
                <div>
                  <label className="label text-[11px] mb-1">Date</label>
                  <input
                    type="date"
                    value={feedingDetails.date || ''}
                    onChange={e => setFeedingDetails(p => ({ ...p, date: e.target.value }))}
                    className="input text-xs py-1"
                  />
                </div>
                <div>
                  <label className="label text-[11px] mb-1">Seed Qty (Lakhs)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={feedingDetails.seed_quantity ?? ''}
                    onChange={e => setFeedingDetails(p => ({ ...p, seed_quantity: e.target.value }))}
                    placeholder="Lakhs"
                    className="input text-xs py-1"
                  />
                </div>
                <div>
                  <label className="label text-[11px] mb-1">ABW (g)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={feedingDetails.abw ?? ''}
                    onChange={e => setFeedingDetails(p => ({ ...p, abw: e.target.value }))}
                    placeholder="grams"
                    className="input text-xs py-1"
                  />
                </div>
                <div>
                  <label className="label text-[11px] mb-1">Daily Feed (kg)</label>
                  <input
                    type="number"
                    step="0.1"
                    value={feedingDetails.daily_feed_quantity ?? ''}
                    onChange={e => setFeedingDetails(p => ({ ...p, daily_feed_quantity: e.target.value }))}
                    placeholder="kg"
                    className="input text-xs py-1"
                  />
                </div>
                <div>
                  <label className="label text-[11px] mb-1">Cumulative Feed (kg)</label>
                  <input
                    type="number"
                    step="0.1"
                    value={feedingDetails.cumulative_feed ?? ''}
                    onChange={e => setFeedingDetails(p => ({ ...p, cumulative_feed: e.target.value }))}
                    placeholder="kg"
                    className="input text-xs py-1"
                  />
                </div>
                <div>
                  <label className="label text-[11px] mb-1">Total Biomass (kg) (Auto)</label>
                  <input
                    type="text"
                    readOnly
                    value={feedingDetails.total_biomass ?? ''}
                    placeholder="Auto ((Seed × ABW) / 1000)"
                    className="input text-xs py-1 bg-gray-50 text-gray-700 font-mono"
                  />
                </div>
                <div>
                  <label className="label text-[11px] mb-1">FCR (Auto)</label>
                  <input
                    type="text"
                    readOnly
                    value={feedingDetails.fcr || '—'}
                    className="input text-xs py-1 bg-gray-50 text-gray-700 font-mono"
                  />
                </div>
                <div>
                  <label className="label text-[11px] mb-1">Check-Tray Qty</label>
                  <input
                    type="text"
                    value={feedingDetails.check_tray_feed_quantity || ''}
                    onChange={e => setFeedingDetails(p => ({ ...p, check_tray_feed_quantity: e.target.value }))}
                    placeholder="e.g. 150g"
                    className="input text-xs py-1"
                  />
                </div>
                <div>
                  <label className="label text-[11px] mb-1">Check-Tray Obs. Time</label>
                  <input
                    type="text"
                    value={feedingDetails.check_tray_observation_time || ''}
                    onChange={e => setFeedingDetails(p => ({ ...p, check_tray_observation_time: e.target.value }))}
                    placeholder="e.g. 1.5 hrs"
                    className="input text-xs py-1"
                  />
                </div>
                <div className="col-span-2 sm:col-span-4 lg:col-span-5">
                  <input
                    type="text"
                    value={feedingDetails.remarks || ''}
                    onChange={e => setFeedingDetails(p => ({ ...p, remarks: e.target.value }))}
                    placeholder="Feeding remarks..."
                    className="input text-xs py-1"
                  />
                </div>
              </div>
            </div>
          )}

          {/* Medication Details (Only displays when selected) */}
          {showMedication && (
            <div className="card">
              <div className="card-header flex items-center justify-between py-2.5 px-4">
                <h3 className="font-semibold text-gray-900 text-sm">Medication & Treatments</h3>
                <button
                  type="button"
                  onClick={addMedication}
                  className="btn-secondary btn-sm py-1 px-2.5 text-xs flex items-center gap-1"
                >
                  <PlusIcon className="w-3 h-3" />
                  <span>Add Entry</span>
                </button>
              </div>
              <div className="card-body p-4 space-y-2">
                {medications.length === 0 ? (
                  <p className="text-xs text-gray-400 italic">No medication entries added. Click &quot;Add Entry&quot; to add.</p>
                ) : (
                  medications.map((med, idx) => (
                    <div key={med.id || idx} className="grid grid-cols-2 sm:grid-cols-6 gap-2 items-center p-2 rounded-lg bg-gray-50 border border-gray-100">
                      <select
                        value={med.treatment_type || 'preventive'}
                        onChange={e => updateMedication(idx, 'treatment_type', e.target.value)}
                        className="input text-xs py-1"
                      >
                        <option value="preventive">Preventive</option>
                        <option value="curative">Curative</option>
                      </select>

                      <select
                        value={med.category || 'probiotics'}
                        onChange={e => updateMedication(idx, 'category', e.target.value)}
                        className="input text-xs py-1"
                      >
                        {MEDICATION_CATEGORIES.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
                      </select>

                      <input
                        type="text"
                        value={med.product_name || ''}
                        onChange={e => updateMedication(idx, 'product_name', e.target.value)}
                        placeholder="Product name"
                        className="input text-xs py-1"
                      />

                      <input
                        type="text"
                        value={med.dosage || ''}
                        onChange={e => updateMedication(idx, 'dosage', e.target.value)}
                        placeholder="Dosage"
                        className="input text-xs py-1"
                      />

                      <input
                        type="text"
                        value={med.disease_identification || ''}
                        onChange={e => updateMedication(idx, 'disease_identification', e.target.value)}
                        placeholder="Disease / target"
                        className="input text-xs py-1"
                      />

                      <div className="flex items-center gap-1">
                        <input
                          type="text"
                          value={med.remarks || ''}
                          onChange={e => updateMedication(idx, 'remarks', e.target.value)}
                          placeholder="Remarks"
                          className="input text-xs py-1 flex-1"
                        />
                        <button
                          type="button"
                          onClick={() => removeMedication(idx)}
                          className="p-1 text-gray-400 hover:text-red-600 rounded"
                        >
                          <TrashIcon className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {showDisease && (
            <div className="card">
              <div className="card-header py-2.5 px-4"><h3 className="font-semibold text-gray-900 text-sm">Disease</h3></div>
              <div className="card-body p-3">
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-1.5">
                  {DISEASE_OPTIONS.map((d) => {
                    const checked = (diseaseDetails.diseases || []).includes(d);
                    return (
                      <label key={d} className={`flex items-center gap-2 rounded border px-2 py-1.5 text-xs cursor-pointer select-none ${checked ? 'bg-gray-100 border-gray-400 text-gray-900 font-semibold' : 'bg-gray-50 border-gray-200 text-gray-700'}`}>
                        <input
                          type="checkbox"
                          className="h-3.5 w-3.5 shrink-0"
                          checked={checked}
                          onChange={() => setDiseaseDetails((prev) => {
                            const cur = prev.diseases || [];
                            return { ...prev, diseases: checked ? cur.filter(x => x !== d) : [...cur, d] };
                          })}
                        />
                        <span className="leading-tight">{d}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* Partial Harvest Section */}
          {showPartialHarvest && (
            <div className="card">
              <div className="card-header flex items-center justify-between py-2.5 px-4">
                <h3 className="font-semibold text-gray-900 text-sm">Partial Harvest</h3>
                <button
                  type="button"
                  onClick={addPartialHarvest}
                  className="btn-secondary btn-sm py-1 px-2.5 text-xs flex items-center gap-1"
                >
                  <PlusIcon className="w-3.5 h-3.5" />
                  <span>+ Partial Harvest</span>
                </button>
              </div>

              <div className="card-body p-4 space-y-3">
                {/* Previous Partial Harvests */}
                {previousPartialHarvests.length > 0 && (
                  <div className="space-y-1.5">
                    <span className="text-xs font-semibold text-gray-700 block">Previous Partial Harvests</span>
                    <div className="overflow-x-auto border border-gray-200 rounded-lg">
                      <table className="table text-xs w-full bg-white">
                        <thead>
                          <tr className="bg-gray-50 text-gray-700">
                            <th className="py-2 px-3 text-left">Harvest #</th>
                            <th className="py-2 px-3 text-left">Date</th>
                            <th className="py-2 px-3 text-left">DOC</th>
                            <th className="py-2 px-3 text-left">Count</th>
                            <th className="py-2 px-3 text-left">ABW (g)</th>
                            <th className="py-2 px-3 text-left">Quantity (kg)</th>
                            <th className="py-2 px-3 text-left">Biomass (kg)</th>
                            <th className="py-2 px-3 text-left">Remarks</th>
                          </tr>
                        </thead>
                        <tbody>
                          {previousPartialHarvests.map((ph, idx) => (
                            <tr key={idx} className="border-t border-gray-100">
                              <td className="py-2 px-3 font-semibold text-gray-900">
                                #{ph.harvest_no || (idx + 1)}
                              </td>
                              <td className="py-2 px-3 text-gray-700">{ph.date || '—'}</td>
                              <td className="py-2 px-3 text-gray-700">{ph.doc || '—'}</td>
                              <td className="py-2 px-3 font-mono text-gray-900">{ph.count || '—'}</td>
                              <td className="py-2 px-3 text-gray-700">{ph.abw || '—'}</td>
                              <td className="py-2 px-3 text-gray-900">{ph.harvested_quantity || '—'}</td>
                              <td className="py-2 px-3 text-gray-900">{ph.harvested_biomass || '—'}</td>
                              <td className="py-2 px-3 text-gray-500">{ph.remarks || '—'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {/* New Partial Harvest Entries */}
                {partialHarvests.map((ph, idx) => {
                  const currentHarvestNum = previousPartialHarvests.length + idx + 1;
                  return (
                    <div key={idx} className="p-2.5 rounded-lg bg-gray-50 border border-gray-100 space-y-1.5">
                      <div className="flex items-center justify-between text-xs text-gray-600 font-medium">
                        <span>Partial Harvest #{currentHarvestNum}</span>
                        {partialHarvests.length > 1 && (
                          <button
                            type="button"
                            onClick={() => removePartialHarvest(idx)}
                            className="text-gray-400 hover:text-gray-600 p-0.5"
                          >
                            <TrashIcon className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2">
                        <div>
                          <label className="text-[10px] text-gray-500 font-medium block mb-0.5">Date</label>
                          <input
                            type="date"
                            value={ph.date || ''}
                            onChange={e => updatePartialHarvest(idx, 'date', e.target.value)}
                            className="input text-xs py-1 w-full"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] text-gray-500 font-medium block mb-0.5">DOC</label>
                          <input
                            type="number"
                            min="0"
                            step="1"
                            value={ph.doc !== '' && ph.doc !== null && ph.doc !== undefined ? String(ph.doc) : ''}
                            onChange={e => updatePartialHarvest(idx, 'doc', e.target.value)}
                            placeholder={watchedTankNumber ? 'Enter DOC' : 'Select farmer & tank'}
                            className="input text-xs py-1 w-full font-mono"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] text-gray-700 font-medium block mb-0.5">
                            Count *
                          </label>
                          <input
                            type="number"
                            step="any"
                            required
                            value={ph.count ?? ''}
                            onChange={e => updatePartialHarvest(idx, 'count', e.target.value)}
                            placeholder="Count *"
                            className="input text-xs py-1 w-full"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] text-gray-500 font-medium block mb-0.5">ABW (g)</label>
                          <input
                            type="number"
                            step="0.01"
                            readOnly
                            value={ph.abw ?? ''}
                            placeholder="Auto (1000/count)"
                            className="input text-xs py-1 w-full bg-gray-100 text-gray-700 cursor-not-allowed font-mono"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] text-gray-500 font-medium block mb-0.5">Quantity (kg)</label>
                          <input
                            type="number"
                            step="0.1"
                            value={ph.harvested_quantity ?? ''}
                            onChange={e => updatePartialHarvest(idx, 'harvested_quantity', e.target.value)}
                            placeholder="Qty (kg)"
                            className="input text-xs py-1 w-full"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] text-gray-500 font-medium block mb-0.5">Biomass (kg)</label>
                          <input
                            type="number"
                            step="0.1"
                            value={ph.harvested_biomass ?? ''}
                            onChange={e => updatePartialHarvest(idx, 'harvested_biomass', e.target.value)}
                            placeholder="Biomass (kg)"
                            className="input text-xs py-1 font-mono w-full"
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Final Harvest Section */}
          {showFinalHarvest && (
            <div className="card">
              <div className="card-header py-2.5 px-4">
                <h3 className="font-semibold text-gray-900 text-sm">Final Harvest</h3>
              </div>

              <div className="card-body p-4 space-y-3">
                <div className="p-2.5 rounded-lg bg-gray-50 border border-gray-100 space-y-1.5">
                  <div className="flex items-center justify-between text-xs text-gray-600 font-medium">
                    <span>Final Harvest</span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-8 gap-2">
                    <div>
                      <label className="text-[10px] text-gray-500 font-medium block mb-0.5">Date</label>
                      <input
                        type="date"
                        value={finalHarvest.date || ''}
                        onChange={e => updateFinalHarvest('date', e.target.value)}
                        className="input text-xs py-1 w-full"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-gray-500 font-medium block mb-0.5">DOC</label>
                      <input
                        type="number"
                        min="0"
                        step="1"
                        value={finalHarvest.doc !== '' && finalHarvest.doc !== null && finalHarvest.doc !== undefined ? String(finalHarvest.doc) : ''}
                        onChange={e => updateFinalHarvest('doc', e.target.value)}
                        placeholder={watchedTankNumber ? 'Enter DOC' : 'Select farmer & tank'}
                        className="input text-xs py-1 w-full font-mono"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-gray-700 font-medium block mb-0.5">
                        Count *
                      </label>
                      <input
                        type="number"
                        step="any"
                        value={finalHarvest.count ?? ''}
                        onChange={e => updateFinalHarvest('count', e.target.value)}
                        placeholder="Count *"
                        className="input text-xs py-1 w-full"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-gray-500 font-medium block mb-0.5">ABW (g)</label>
                      <input
                        type="number"
                        step="0.01"
                        readOnly
                        value={finalHarvest.abw ?? ''}
                        placeholder="Auto (1000/count)"
                        className="input text-xs py-1 w-full bg-gray-100 text-gray-700 cursor-not-allowed font-mono"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-gray-500 font-medium block mb-0.5">Quantity (kg)</label>
                      <input
                        type="number"
                        step="0.1"
                        value={finalHarvest.harvested_quantity ?? ''}
                        onChange={e => updateFinalHarvest('harvested_quantity', e.target.value)}
                        placeholder="Qty (kg)"
                        className="input text-xs py-1 w-full"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-gray-500 font-medium block mb-0.5">Biomass (kg)</label>
                      <input
                        type="number"
                        step="0.1"
                        value={finalHarvest.harvested_biomass ?? ''}
                        onChange={e => updateFinalHarvest('harvested_biomass', e.target.value)}
                        placeholder="Biomass (kg)"
                        className="input text-xs py-1 font-mono w-full"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-gray-500 font-medium block mb-0.5">Total Feed (kg)</label>
                      <input
                        type="number"
                        step="0.1"
                        value={finalHarvest.total_feed ?? feedingDetails.cumulative_feed ?? ''}
                        onChange={e => updateFinalHarvest('total_feed', e.target.value)}
                        placeholder="Feed (kg)"
                        className="input text-xs py-1 font-mono w-full"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-gray-500 font-medium block mb-0.5">FCR (Auto)</label>
                      <input
                        type="number"
                        step="0.01"
                        value={finalHarvest.fcr || (harvestDerived.fcr !== '—' ? harvestDerived.fcr : '') || feedingDetails.fcr || ''}
                        onChange={e => updateFinalHarvest('fcr', e.target.value)}
                        placeholder="FCR"
                        className="input text-xs py-1 font-mono w-full bg-emerald-50/50 text-emerald-800 font-semibold"
                      />
                    </div>
                  </div>
                </div>

                {/* Production Summary Strip */}
                <div className="pt-2 border-t border-gray-100 flex flex-wrap items-center justify-between gap-3 text-xs text-gray-600">
                  <div>Total Biomass: <span className="font-semibold text-gray-900 font-mono">{harvestDerived.totalBiomass} kg</span></div>
                  <div>Total Feed: <span className="font-semibold text-gray-900 font-mono">{harvestDerived.totalFeed}</span></div>
                  <div>FCR: <span className="font-semibold text-emerald-700 font-mono font-bold">{harvestDerived.fcr}</span></div>
                  <div>Total Count: <span className="font-semibold text-gray-900 font-mono">{harvestDerived.totalCount}</span></div>
                  <div>Harvested Seed: <span className="font-semibold text-indigo-700 font-mono">{harvestDerived.harvestedSeed}</span></div>
                  <div>Survival: <span className={`font-semibold font-mono ${isNaN(parseFloat(harvestDerived.survival)) ? 'text-gray-900' : parseFloat(harvestDerived.survival) < 50 ? 'text-red-600' : parseFloat(harvestDerived.survival) <= 100 ? 'text-blue-600' : 'text-emerald-600'}`}>{harvestDerived.survival}</span></div>
                </div>
              </div>
            </div>
          )}

          {/* Sampling Data (Only displays when Sampling Data is selected) */}
          {showSampling && (
            <div className="card">
              <div className="card-header py-2.5 px-4">
                <h3 className="font-semibold text-gray-900 text-sm">Sampling Data</h3>
              </div>
              <div className="card-body p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                <div>
                  <label className="label text-[11px] mb-1">Count</label>
                  <input
                    type="number"
                    step="any"
                    value={samplingDetails.count ?? ''}
                    onChange={e => {
                      const rawCount = e.target.value;
                      const countVal = parseFloat(rawCount);
                      const nextAbw = !Number.isNaN(countVal) && countVal > 0 ? (1000 / countVal).toFixed(2) : '';
                      const baseChartFeed = nextAbw ? getCumulativeFeedFromChart(nextAbw) : '';
                      const baseChartFeedVal = baseChartFeed ? parseFloat(baseChartFeed) : null;
                      const seedLakhs = totalSeedCount ? totalSeedCount / 100000 : null;
                      const rawChartFeed = (baseChartFeedVal !== null && !Number.isNaN(baseChartFeedVal))
                        ? (seedLakhs ? baseChartFeedVal * seedLakhs : baseChartFeedVal)
                        : null;
                      const partialBioSum = previousPartialHarvests.reduce((sum, p) => {
                        const b = parseFloat(p?.harvested_biomass || p?.harvested_quantity || p?.biomass || 0);
                        return sum + (!Number.isNaN(b) && b > 0 ? b : 0);
                      }, 0);
                      const nextChartFeed = rawChartFeed !== null
                        ? Math.max(0, rawChartFeed - partialBioSum).toFixed(2)
                        : '';
                      setSamplingDetails(p => ({
                        ...p,
                        count: rawCount,
                        present_abw: nextAbw,
                        cumulative_feed_chart: nextChartFeed,
                      }));
                    }}
                    placeholder="e.g. 80"
                    className="input text-xs py-1"
                  />
                </div>
                <div>
                  <label className="label text-[11px] mb-1">Present ABW (g) (Auto)</label>
                  <input
                    type="text"
                    readOnly
                    tabIndex={-1}
                    value={samplingDetails.present_abw ?? ''}
                    placeholder="Auto (1000/count)"
                    className="input text-xs py-1 bg-gray-100 text-gray-800 cursor-not-allowed font-mono select-none"
                  />
                </div>
                <div>
                  <label className="label text-[11px] mb-1">Previous ABW (g)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={samplingDetails.previous_abw !== '' && samplingDetails.previous_abw !== null && samplingDetails.previous_abw !== undefined ? samplingDetails.previous_abw : ''}
                    onChange={e => {
                      const val = e.target.value;
                      setPrevAbwManual(val !== '');
                      setSamplingDetails(p => ({ ...p, previous_abw: val }));
                    }}
                    placeholder="0 for first sampling"
                    className="input text-xs py-1 font-mono"
                  />
                </div>
                <div>
                  <label className="label text-[11px] mb-1">DOC</label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={samplingDetails.doc !== '' && samplingDetails.doc !== null && samplingDetails.doc !== undefined ? String(samplingDetails.doc) : ''}
                    onChange={e => setSamplingDetails(p => ({ ...p, doc: e.target.value }))}
                    placeholder={watchedTankNumber ? 'Enter DOC' : 'Select farmer & tank'}
                    className="input text-xs py-1 font-mono"
                  />
                </div>
                <div>
                  <label className="label text-[11px] mb-1">Previous Date</label>
                  <input
                    type="date"
                    value={samplingDetails.previous_sampling_date || ''}
                    onChange={e => {
                      const val = e.target.value;
                      setPrevSamplingDateManual(Boolean(val));
                      setSamplingDetails(p => ({ ...p, previous_sampling_date: val }));
                    }}
                    className="input text-xs py-1 font-mono"
                  />
                </div>
                <div>
                  <label className="label text-[11px] mb-1">Duration (Days)</label>
                  <input
                    type="text"
                    readOnly
                    tabIndex={-1}
                    value={samplingDetails.duration_days !== '' && samplingDetails.duration_days !== null && samplingDetails.duration_days !== undefined ? `${samplingDetails.duration_days} days` : ''}
                    placeholder="Auto (Date − Prev Date)"
                    className="input text-xs py-1 bg-gray-100 text-gray-800 cursor-not-allowed font-mono select-none"
                  />
                </div>
                <div>
                  <label className="label text-[11px] mb-1">Growth Between Samplings (g) (Auto)</label>
                  <input
                    type="text"
                    readOnly
                    tabIndex={-1}
                    value={samplingDetails.growth_increment !== '' && samplingDetails.growth_increment !== null && samplingDetails.growth_increment !== undefined ? `${samplingDetails.growth_increment} g` : ''}
                    placeholder="Auto (Present ABW − Prev ABW)"
                    className="input text-xs py-1 bg-gray-100 text-gray-800 cursor-not-allowed font-mono select-none"
                  />
                </div>
                <div>
                  <label className="label text-[11px] mb-1">Feed Consumption (kg)</label>
                  <input
                    type="number"
                    step="0.1"
                    value={samplingDetails.cumulative_feed_consumption ?? ''}
                    onChange={e => setSamplingDetails(p => ({ ...p, cumulative_feed_consumption: e.target.value }))}
                    placeholder="Cumulative feed consumption"
                    className="input text-xs py-1"
                  />
                </div>
                <div>
                  <label className="label text-[11px] mb-1">Cumulative Feed (as per chart)</label>
                  <input
                    type="text"
                    readOnly
                    tabIndex={-1}
                    value={samplingDetails.cumulative_feed_chart ?? ''}
                    placeholder="Auto from ABW chart (3.0–34.0 g)"
                    className="input text-xs py-1 bg-gray-100 text-gray-800 cursor-not-allowed font-mono select-none"
                  />
                </div>
                <div>
                  <label className="label text-[11px] mb-1">Estimated Survival % (Auto)</label>
                  <input
                    type="text"
                    readOnly
                    tabIndex={-1}
                    value={samplingDetails.estimated_survival_pct !== '' && samplingDetails.estimated_survival_pct !== null && samplingDetails.estimated_survival_pct !== undefined ? `${samplingDetails.estimated_survival_pct}%` : ''}
                    placeholder="Auto ((Feed / Chart Feed) × 100)"
                    className="input text-xs py-1 bg-gray-100 text-gray-800 cursor-not-allowed font-mono select-none"
                  />
                </div>
                <div>
                  <label className="label text-[11px] mb-1">Biomass (kg) (Auto)</label>
                  <input
                    type="text"
                    readOnly
                    tabIndex={-1}
                    value={samplingDetails.biomass ?? ''}
                    placeholder={totalSeedCount ? 'Auto ((Live Seed × ABW) / 1000)' : (watchedTankNumber ? 'No seed qty set for tank' : 'Select farmer & tank')}
                    className="input text-xs py-1 bg-gray-100 text-gray-800 cursor-not-allowed font-mono select-none"
                  />
                </div>
                <div>
                  <label className="label text-[11px] mb-1">Approx FCR (Auto)</label>
                  <input
                    type="text"
                    readOnly
                    tabIndex={-1}
                    value={samplingDetails.estimated_fcr ?? ''}
                    placeholder="Auto (Feed / Biomass)"
                    className="input text-xs py-1 bg-emerald-50/60 text-emerald-800 font-semibold cursor-not-allowed font-mono select-none"
                  />
                </div>
                <div className="sm:col-span-2 lg:col-span-3">
                  <label className="label text-[11px] mb-1">Remarks</label>
                  <textarea
                    rows={2}
                    value={samplingDetails.remarks ?? ''}
                    onChange={e => setSamplingDetails(p => ({ ...p, remarks: e.target.value }))}
                    placeholder="Enter remarks..."
                    className="input text-xs"
                  />
                </div>
              </div>
            </div>
          )}

          {/* Meeting Notes */}
          {!showSampling && (
          <div className="card">
            <div className="card-header py-2.5 px-4"><h3 className="font-semibold text-gray-900 text-sm">Notes</h3></div>
            <div className="card-body p-4 space-y-3">
              <textarea {...register('meeting_highlights')} className="input text-xs" rows={2} placeholder="Meeting highlights / discussion..." />
              <div className={`grid grid-cols-1 ${isAdmin ? 'sm:grid-cols-3' : 'sm:grid-cols-2'} gap-2.5`}>
                <input {...register('visit_outcome')} className="input text-xs py-1" placeholder="Visit outcome" />
                <input {...register('next_action')} className="input text-xs py-1" placeholder="Next action" />
                {isAdmin && (
                  <input type="date" {...register('next_followup_date')} className="input text-xs py-1" title="Next Follow-up Date" />
                )}
              </div>
            </div>
          </div>
          )}
        </fieldset>

        {/* Action Buttons */}
        <div className="flex gap-2 justify-end pb-8">
          <button type="button" onClick={() => navigate(-1)} className="btn-secondary btn-sm">
            {isLocked ? 'Back' : 'Cancel'}
          </button>
          {!isLocked && (
            <button type="submit" disabled={loading} className="btn-primary btn-sm">
              {loading ? <><Spinner size="xs" /> Saving...</> : isEdit ? 'Update Visit' : 'Submit Visit'}
            </button>
          )}
        </div>
      </form>
    </div>
  );
}
