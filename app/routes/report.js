import express from 'express'

import { downloadController as download } from '../controllers/download.js'
import { reportController as report } from '../controllers/report.js'

const router = express.Router({ strict: true, mergeParams: true })

router.get('/', report.list)

router.get('/download', report.showDownload)
router.post('/download', report.updateDownload)

router.all('/download/:type', download.readForm())
router.get('/download/:type', download.showForm)
router.post('/download/:type', download.download)

router.all('/:view', report.readAll)
router.get('/:view', report.show)
router.post('/:view', report.filterList)

export const reportRoutes = router
