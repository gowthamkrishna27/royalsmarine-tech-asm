const router = require('express').Router();
const { listVisits, createVisit, getVisit, updateVisit, deleteVisit, approveVisit, uploadAttachment, exportVisits, getVisitFilters } = require('../controllers/visitController');
const { authenticate, authorize } = require('../middleware/auth');
const { visitUpload } = require('../config/multer');

const managerRoles = ['super_admin', 'admin', 'sales_manager'];

router.get('/export', authenticate, exportVisits);
router.get('/filters', authenticate, getVisitFilters);
router.get('/', authenticate, listVisits);
router.post('/', authenticate, authorize('sales_manager', 'sales_executive'), createVisit);
router.get('/:id', authenticate, getVisit);
router.put('/:id', authenticate, updateVisit);
router.delete('/:id', authenticate, authorize('super_admin', 'admin'), deleteVisit);
router.patch('/:id/approve', authenticate, authorize(...managerRoles), approveVisit);
router.post('/:id/attachments', authenticate, visitUpload.array('files', 5), uploadAttachment);

module.exports = router;
