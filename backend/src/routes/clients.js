const router = require('express').Router();
const {
  listClients, lookupClients, createClient, getClient, updateClient, deleteClient, getClientProfile, exportClients, importClients,
  listPonds, createPond, updatePond, deletePond, startNewCycle, getMapLocations, listHarvestedTanks, listFcrTanks, exportFcrTanks, listDealers, listCountTanks, exportCountTanks, listSeedTanks, exportSeedTanks,
} = require('../controllers/clientController');
const { authenticate, authorize } = require('../middleware/auth');
const multer = require('multer');

const noViewer = ['super_admin', 'admin', 'sales_manager', 'sales_executive', 'backend_ops'];
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

router.get('/export', authenticate, exportClients);
router.get('/lookup', authenticate, lookupClients);
router.get('/map-locations', authenticate, getMapLocations);
router.get('/harvested-tanks', authenticate, listHarvestedTanks);
router.get('/fcr-tanks', authenticate, listFcrTanks);
router.get('/fcr-export', authenticate, exportFcrTanks);
router.get('/dealers', authenticate, listDealers);
router.get('/count-tanks', authenticate, listCountTanks);
router.get('/count-export', authenticate, exportCountTanks);
router.get('/seed-tanks', authenticate, listSeedTanks);
router.get('/seed-export', authenticate, exportSeedTanks);
router.post('/tanks/:pondId/new-cycle', authenticate, authorize('super_admin', 'admin', 'sales_manager'), startNewCycle);
router.post('/import', authenticate, authorize('super_admin', 'admin', 'sales_manager'), upload.single('file'), importClients);
router.get('/', authenticate, listClients);
router.post('/', authenticate, authorize(...noViewer), createClient);
router.get('/:id', authenticate, getClient);
router.get('/:id/profile', authenticate, getClientProfile);
router.put('/:id', authenticate, authorize(...noViewer), updateClient);
router.delete('/:id', authenticate, authorize('super_admin', 'admin'), deleteClient);

// Pond routes
router.get('/:id/ponds', authenticate, listPonds);
router.post('/:id/ponds', authenticate, authorize(...noViewer), createPond);
router.put('/:id/ponds/:pondId', authenticate, authorize(...noViewer), updatePond);
router.delete('/:id/ponds/:pondId', authenticate, authorize(...noViewer), deletePond);

module.exports = router;
