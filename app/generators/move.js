import { MoveSource, UploadType } from '../enums.js'
import { Move } from '../models.js'

/**
 * URN used for children whose school is not known
 */
const UNKNOWN_SCHOOL_URN = '888888'

/**
 * Generate a school move reported by an upload
 *
 * @param {Upload} upload - Upload reporting move
 * @param {Patient} patient - Patient moving school
 * @param {string} from_urn - URN of school moving from
 * @param {string} to_urn - URN of school moving to
 * @returns {Move} School move
 */
function generateMove(upload, patient, from_urn, to_urn) {
  return new Move({
    createdAt: upload.uploadedAt,
    source:
      upload.type === UploadType.School ? MoveSource.School : MoveSource.Cohort,
    from_urn,
    to_urn,
    patient_uuid: patient.uuid,
    upload_id: upload.id
  })
}

/**
 * Generate school moves found in an upload
 *
 * When a file is uploaded, the records in it are compared with those in
 * Mavis. Where a child’s school differs, the upload reports a school move,
 * which a SAIS team then reviews. Each move is linked to the upload that
 * reported it, so that school admins and SAIS teams see the same moves.
 *
 * Moves are worked out from who is in the file, as Mavis does:
 *
 * - Joining (class lists): children in the class list who Mavis records as
 *   attending another school
 * - Leaving (class lists): children Mavis records as attending the school,
 *   in the year groups uploaded for, who are missing from the class list.
 *   They move to an unknown school, as a class list doesn’t say where a child
 *   went.
 * - Moving (child records): children whose school in the file differs from
 *   the one in Mavis
 *
 * Vaccination records don’t include a child’s school, so never report moves.
 *
 * @param {Upload} upload - Upload
 * @param {Array<Patient>} patients - All patient records
 * @returns {Array<Move>} School moves
 */
export function generateUploadMoves(upload, patients) {
  if (!upload.hasPassedChecks) {
    return []
  }

  const patientsByUuid = new Map(
    patients.map((patient) => [patient.uuid, patient])
  )

  switch (upload.type) {
    case UploadType.School: {
      const yearGroups = (upload.yearGroups || []).map(Number)
      const inClassList = new Set(upload.patient_uuids)

      const joining = upload.records
        .map(({ patient_uuid }) => patientsByUuid.get(patient_uuid))
        .filter((patient) => patient.school_id !== upload.school_id)

      const leaving = patients.filter(
        (patient) =>
          patient.school_id === upload.school_id &&
          yearGroups.includes(patient.yearGroup) &&
          !patient.isPastSchoolYearGroups &&
          !inClassList.has(patient.uuid)
      )

      return [
        ...joining.map((patient) =>
          generateMove(upload, patient, patient.school_id, upload.school_id)
        ),
        ...leaving.map((patient) =>
          generateMove(upload, patient, upload.school_id, UNKNOWN_SCHOOL_URN)
        )
      ]
    }
    case UploadType.Cohort:
      return upload.records
        .filter(({ patient_uuid, school_id }) => {
          const patient = patientsByUuid.get(patient_uuid)
          return school_id && school_id !== patient.school_id
        })
        .map(({ patient_uuid, school_id }) => {
          const patient = patientsByUuid.get(patient_uuid)
          return generateMove(upload, patient, patient.school_id, school_id)
        })
    default:
      return []
  }
}

/**
 * @import { Patient, Upload } from '../models.js'
 */
