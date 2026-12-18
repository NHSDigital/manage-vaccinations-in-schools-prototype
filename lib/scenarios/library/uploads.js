import { fakerEN_GB as faker } from '@faker-js/faker'

import { UploadRecordResolution, UploadType } from '../../../app/enums.js'
import {
  defaultUploadProfile,
  getUploadProfile
} from '../../../app/generators/upload-profile.js'
import { generateUploadFile } from '../../../app/generators/upload-record.js'
import { Patient, School, Upload } from '../../../app/models.js'
import { removeDays, today } from '../../../app/utils/date.js'
import { resolveUploadRecord } from '../../../app/utils/upload.js'
import { defineScenario } from '../define-scenario.js'
import { createUpload } from '../helpers.js'

/**
 * Get chances for close match fields where only one field differs
 *
 * @param {string} field - Field that differs
 * @returns {Record<string, number>} Chance each field differs
 */
function onlyField(field) {
  return Object.fromEntries(
    Object.keys(defaultUploadProfile.closeMatchFields).map((key) => [
      key,
      key === field ? 1 : 0
    ])
  )
}

/**
 * Resolve every issue in an approved upload, as SAIS teams tend to
 *
 * Based on class lists uploaded in November 2026, most close matches are
 * accepted, but only about half of those where just the name differs. A
 * child with a completely different first name is a twin, so both records
 * are kept. About a third of class list school moves are ignored.
 *
 * @param {Upload} upload - Upload
 * @param {object} context - Context
 */
function resolveIssues(upload, context) {
  const closeMatches = upload.records.filter((record) => record.isCloseMatch)

  for (const { patient_uuid } of closeMatches) {
    // Find the upload again, as each resolution updates it
    const current = Upload.findOne(upload.id, context)
    const record = current.findRecord(patient_uuid)

    const { firstName } = record.changes
    const fields = Object.keys(record.changes)
    const isTwin =
      record.canKeepBoth &&
      firstName &&
      !firstName.includes(record.patient.firstName) &&
      !record.patient.firstName.includes(firstName)
    const isNameOnly = fields.every((field) =>
      ['firstName', 'lastName'].includes(field)
    )

    let resolution
    if (isTwin) {
      resolution = UploadRecordResolution.KeptBoth
    } else if (faker.datatype.boolean(isNameOnly ? 0.5 : 0.85)) {
      resolution = UploadRecordResolution.Accepted
    } else {
      resolution = UploadRecordResolution.Rejected
    }

    resolveUploadRecord(current, record, resolution, context)
  }

  for (const move of upload.moves) {
    if (faker.datatype.boolean(1 / 3)) {
      move.ignore(move.uuid, context)
    } else {
      move.switch(move.uuid, context)
    }
  }
}

export default defineScenario({
  name: 'Uploads',
  description:
    'Uploads that need review, each with an unusually high number of school moves, close matches or archived parent contacts, based on things that have happened to SAIS teams. Two uploads can’t be reviewed: one failed, as too few records matched PDS, and one is invalid, as it includes the same pupils twice. One upload has nothing unusual, to compare with. Two approved uploads: one with issues still to resolve, and one where every issue has been resolved.',
  run(context, shared) {
    const { nurse } = shared

    // Schools in the nurse’s team with pupils, largest first
    const schools = School.findAll(context)
      .filter(
        ({ isHomeOrUnknown, team_ids, patients }) =>
          !isHomeOrUnknown &&
          team_ids.includes(nurse.team_id) &&
          patients.length > 0
      )
      .sort((a, b) => b.patients.length - a.patients.length)
    // Two schools of the same phase, so a class list for one could be
    // uploaded to the other
    const isSamePhase = (a, b) => a.id !== b.id && a.phase === b.phase
    const school =
      schools.find((a) => schools.some((b) => isSamePhase(a, b))) || schools[0]
    const otherSchool = schools.find((b) => isSamePhase(school, b))

    // Pupils a school’s class list should include
    const getPupils = ({ patients }) =>
      patients.filter((patient) => !patient.isPastSchoolYearGroups)
    const toRecords = (patients) =>
      patients.map(({ uuid }) => ({ patient_uuid: uuid }))

    const pupils = getPupils(school)
    const children = Patient.findAll(context)
      .filter((patient) => !patient.isPastSchoolYearGroups)
      .slice(0, 200)

    const uploads = []

    // Nothing unusual
    uploads.push({
      label: 'Nothing unusual',
      upload: createUpload(context, nurse, {
        fileName: 'class-list.csv',
        type: UploadType.School,
        school,
        records: toRecords(pupils)
      })
    })

    // A class list for one school, uploaded to another, so every pupil in
    // the file is joining and every pupil at the school is leaving
    if (otherSchool) {
      uploads.push({
        label: 'Class list uploaded to the wrong school',
        upload: createUpload(context, nurse, {
          fileName: 'class-list-wrong-school.csv',
          type: UploadType.School,
          school,
          records: toRecords(
            getPupils(otherSchool).filter(({ yearGroup }) =>
              school.yearGroups.includes(yearGroup)
            )
          )
        })
      })
    }

    // Half the pupils are missing, so are leaving the school
    uploads.push({
      label: 'Class list missing half its pupils',
      upload: createUpload(context, nurse, {
        fileName: 'class-list-incomplete.csv',
        type: UploadType.School,
        school,
        records: toRecords(pupils.filter((_patient, index) => index % 2))
      })
    })

    // No parents’ details, so approving the class list archives every parent
    // of the pupils in it
    uploads.push({
      label: 'Class list without parents’ details',
      upload: createUpload(context, nurse, {
        fileName: 'class-list-no-parents.csv',
        type: UploadType.School,
        school,
        records: toRecords(pupils),
        profile: {
          newRate: 0,
          file: { parentDetails: false }
        }
      })
    })

    // Registration groups from last year that haven’t been cleared, so every
    // pupil’s registration group differs
    uploads.push({
      label: 'Class list with last year’s registration groups in Mavis',
      upload: createUpload(context, nurse, {
        fileName: 'class-list-new-registration-groups.csv',
        type: UploadType.School,
        school,
        records: toRecords(pupils),
        profile: {
          newRate: 0,
          closeMatchRate: 1,
          updatedRate: 0,
          closeMatchFields: onlyField('registrationGroup'),
          twinRate: 0
        }
      })
    })

    // Dates in the registration group column, so every child’s registration
    // group differs
    uploads.push({
      label: 'Child records with dates in the registration group column',
      upload: createUpload(context, nurse, {
        fileName: 'child-records-registration-dates.csv',
        type: UploadType.Cohort,
        records: toRecords(children),
        profile: {
          newRate: 0,
          closeMatchRate: 1,
          updatedRate: 0,
          closeMatchFields: onlyField('registrationGroup'),
          twinRate: 0
        }
      })
    })

    // Dates of birth in the wrong format, so too few records match PDS and
    // the upload fails
    uploads.push({
      label: 'Class list with dates of birth in the wrong format',
      upload: createUpload(context, nurse, {
        fileName: 'class-list-dates-of-birth.csv',
        type: UploadType.School,
        school,
        records: toRecords(pupils),
        profile: {
          newRate: 0.05,
          closeMatchRate: 0.9,
          updatedRate: 0,
          closeMatchFields: { ...onlyField('dob'), yearGroup: 0.5 },
          twinRate: 0,
          pdsMatchRate: 0.4
        }
      })
    })

    // The same pupils twice, for example from copying rows between
    // spreadsheets, so the file is invalid: one with an NHS number, and one
    // without, who matches the same child in Mavis
    const pupilsTwice = [
      pupils.find((patient) => !patient.hasMissingNhsNumber),
      pupils.find((patient) => patient.hasMissingNhsNumber)
    ].filter(Boolean)
    uploads.push({
      label: 'Class list with the same pupils twice',
      upload: createUpload(context, nurse, {
        fileName: 'class-list-duplicate-rows.csv',
        type: UploadType.School,
        school,
        records: toRecords([...pupils, ...pupilsTwice])
      })
    })

    // Out-of-date records, from a team that’s new to Mavis, where lots of
    // children are recorded at a different school
    const outOfDateProfile = getUploadProfile({
      file: { differentSchool: { min: 80, max: 100 } }
    })
    const outOfDateUpload = new Upload(
      {
        type: UploadType.Cohort,
        uploadedAt: removeDays(today(), 1),
        records: toRecords(children)
      },
      context
    )
    uploads.push({
      label: 'Out-of-date child records',
      upload: createUpload(context, nurse, {
        fileName: 'child-records-out-of-date.csv',
        type: UploadType.Cohort,
        records: generateUploadFile(
          outOfDateUpload,
          Patient.findAll(context),
          outOfDateProfile
        ),
        profile: outOfDateProfile
      })
    })

    // Approved, with a few pupils leaving the school
    const getApprovedRecords = (patients) =>
      toRecords(patients.filter((_patient, index) => index % 10))

    uploads.push({
      label: 'Approved, with issues',
      upload: createUpload(context, nurse, {
        fileName: 'class-list-approved-with-issues.csv',
        type: UploadType.School,
        school,
        records: getApprovedRecords(pupils),
        approved: true
      })
    })

    const resolvedSchool = otherSchool || school
    const resolvedUpload = createUpload(context, nurse, {
      fileName: 'class-list-approved.csv',
      type: UploadType.School,
      school: resolvedSchool,
      records: getApprovedRecords(getPupils(resolvedSchool)),
      approved: true
    })
    resolveIssues(resolvedUpload, context)
    uploads.push({
      label: 'Approved, all issues resolved',
      upload: resolvedUpload
    })

    return {
      startUrl: '/uploads',
      links: uploads.map(({ label, upload }) => ({
        label,
        href: upload.uri
      }))
    }
  }
})
