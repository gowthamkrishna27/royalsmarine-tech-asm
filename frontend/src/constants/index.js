export const API_BASE = import.meta.env.VITE_API_URL
  ? `${import.meta.env.VITE_API_URL.replace(/\/$/, '')}/api/v1`
  : '/api/v1';
export const MAPBOX_TOKEN = import.meta.env.VITE_MAPBOX_TOKEN || '';
export const GOOGLE_MAPS_API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';

export const ROLES = {
  SUPER_ADMIN: 'super_admin',
  ADMIN: 'admin',
  SALES_MANAGER: 'sales_manager',
  SALES_EXECUTIVE: 'sales_executive',
  BACKEND_OPS: 'backend_ops',
  MANAGEMENT: 'management',
};

export const ROLE_LABELS = {
  sales_executive: 'Technical Executive',
  sales_manager: 'Area Executive Manager',
  admin: 'Administrator',
  super_admin: 'Super Admin',
  backend_ops: 'Operations',
  management: 'Management',
};

export const formatRole = (role) => ROLE_LABELS[role] || (role ? role.replace(/_/g, ' ') : '');



export const MEETING_TYPES = [
  { value: 'casual', label: 'Casual Visit' },
  { value: 'conversion_purpose', label: 'Conversion Purpose' },
  { value: 'water_quality', label: 'Water Quality' },
  { value: 'feeding_details', label: 'Feeding Details' },
  { value: 'medication_details', label: 'Medication & Treatments' },
  { value: 'disease', label: 'Disease' },
  { value: 'partial_harvest', label: 'Partial Harvest' },
  { value: 'final_harvest', label: 'Final Harvest' },
  { value: 'harvest_details', label: 'Harvest Details' },
  { value: 'sampling_data', label: 'Sampling Data' },
  { value: 'follow_up', label: 'Follow-up' },
  { value: 'cold_call', label: 'Cold Call' },
  { value: 'order_discussion', label: 'Order Discussion' },
  { value: 'other', label: 'Other' },
];

export const CLIENT_TYPES = [
  { value: 'existing_client', label: 'Existing Farmer' },
  { value: 'new_prospect', label: 'New' },
];

export const DEALER_NAMES = [
  // East Godavari Dist.
  'Mahalakshmi Aqua Market',
  'Meridian Aqua',
  'P V V BHASKARA VARMA',
  'Sai Sirish Aqua Farms',
  'Sai Sowjanya Aquatics',
  'Sri Kodanda Rama Enterprises',
  'Sri Siva Ganesh Enterprises, Mummidivaram',
  'Sri VijayaLakshmi Agencies,Penuguduru',
  'Thriveni Traders',
  'Vadapalli Vasu Raju',
  // Krishna Dist.
  'Krishna Chaitanya Aqua, Kaikaluru',
  'N K Aqua Life',
  'Sri Vijaya Aqua Feeds and Needs, Kaikaluru',
  // West Godavari Dist. - Akiveedu
  'Deekshini Aqua Feeds and Needs',
  'Kanaka Durga Aqua Feeds and Needs, Alapadu',
  'Kanumuri Balarama Raju Garu, Ibhimavaram',
  // West Godavari Dist. - Bhimavaram
  'Haricharan Aqua',
  'Karthikeya Agencies',
  'Lalitha Aqua Feeds and Needs, Mekaladibba',
  'Mahadeva Enterprises',
  'Radha Krishna Varma, Kolamuru',
  'Satya Sudha Aqua Feeds & Needs',
  'Sri Ram Aqua Feeds and Needs, Pedapulleru',
  'Trishul Biotech',
  // West Godavari Dist. - Ganapavaram
  'Bhanu Aqua Feeds, Amudalapalle',
  'Satya Aqua Feeds And Needs, Pedanindrakolanu',
  'Shankaram Aqua',
  'Sri Vasista Aqua Traders',
  // West Godavari Dist. - Kalidindi
  'Lalitha devi aqua feeds needs,Doddanapudi',
  'Maruthi Agencies',
  'MSR Trading, Korukollu',
  'Sri Lakshmi Narayana Aqua Enterprises',
  'Varma Enterprises, Tadinada',
  // West Godavari Dist. - Machilipatnam & Eluru
  'National Aqua Feeds and Needs',
  'Srinivasa Aqua Traders, Pedapadu',
  // West Godavari Dist. - Malkipuram
  'Alluru Vijaya Rama Raju Sakkinetipalli',
  'Sree Aqua Feeds and Trading',
  'Sri Lakshmi Sai Aqua Agencies, Malkipuram',
  'Sri Lvs Aqua Feeds',
  // West Godavari Dist. - Palakollu
  'Gurukrupa Enterprises',
  'VR Agencies',
];

export const VISIT_APPROVAL = {
  pending: { label: 'Pending', badge: 'badge-yellow' },
  approved: { label: 'Approved', badge: 'badge-green' },
  rejected: { label: 'Rejected', badge: 'badge-red' },
};

export const FOLLOWUP_PRIORITY = {
  low: { label: 'Low', badge: 'badge-gray' },
  medium: { label: 'Medium', badge: 'badge-blue' },
  high: { label: 'High', badge: 'badge-red' },
};

export const FOLLOWUP_STATUS = {
  pending: { label: 'Pending', badge: 'badge-yellow' },
  completed: { label: 'Completed', badge: 'badge-green' },
  overdue: { label: 'Overdue', badge: 'badge-red' },
  cancelled: { label: 'Cancelled', badge: 'badge-gray' },
};


export const POND_STATUSES = [
  { value: 'active', label: 'Active', color: 'green' },
  { value: 'fallow', label: 'Fallow / Empty', color: 'gray' },
  { value: 'nursery', label: 'Nursery', color: 'blue' },
  { value: 'harvested', label: 'Harvested', color: 'yellow' },
  { value: 'inactive', label: 'Inactive', color: 'red' },
];

export const CULTURE_TYPES = [
  'Vannamei (Whiteleg Shrimp)',
  'Black Tiger Shrimp',
  'Freshwater Prawn (Scampi)',
  'Fish (Tilapia)',
  'Fish (Rohu / Catla / Carp)',
  'Fish (Pangasius / Catfish)',
  'Fish (Seabass / Bhetki)',
  'Polyculture',
  'Other',
];

export const WATER_TYPES = [
  'Brackish Water',
  'Freshwater',
  'Saline / Sea Water',
  'Borewell / Ground Water',
];

export const WATER_SOURCES = [
  { value: 'bore', label: 'Bore' },
  { value: 'creek', label: 'Creek' },
  { value: 'both', label: 'Both' },
];

export const SOIL_TYPES = [
  { value: 'loam', label: 'Loam' },
  { value: 'clay', label: 'Clay' },
  { value: 'sandy', label: 'Sandy' },
];

