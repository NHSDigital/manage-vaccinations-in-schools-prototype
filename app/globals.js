import _ from 'lodash'
import { decorate } from 'nhsuk-decorated-components'
import { formatPhoneNumber } from 'nhsuk-prototype-kit/nunjucks-filters'

import { healthQuestions } from './datasets/health-questions.js'
import {
  AuditEventType,
  ContactType,
  InstructionStatus,
  PatientConsentStatus,
  PatientRefusedStatus,
  PatientStatus,
  PsdUsage,
  VaccinationProtocol
} from './enums.js'
import { en } from './locales/en.js'
import { ContactRelationship, Location, User } from './models.js'
import i18n from './utils/i18n.js'
import { getPsdUsageText, getSessionActivityCount } from './utils/session.js'
import {
  camelToKebabCase,
  formatHealthAnswer,
  formatHealthQuestionForYoungPerson,
  formatLink,
  formatMarkdown
} from './utils/string.js'

/**
 * Prototype specific global functions for use in Nunjucks templates.
 *
 * @returns {object} Globals
 */
export default () => {
  const globals = {}

  globals.decorate = decorate

  /**
   * Get boolean form field items
   *
   * @returns {object} Form field items
   */
  globals.getBooleanItems = function () {
    return [
      { label: 'Yes', value: true },
      { label: 'No', value: false }
    ]
  }

  /**
   * Get form field items for a given Enum
   *
   * @param {object} Enum - Enumerable name
   * @returns {object} Form field items
   */
  globals.enumItems = function (Enum) {
    return Object.entries(Enum).map(([, value]) => ({
      text: value,
      value
    }))
  }

  /**
   * Get form field items for assigning a location to one of a team’s subteams
   *
   * @param {import('./models.js').Team} team - Parent team
   * @returns {Array<object>} Form field items
   */
  globals.subteamItems = function (team) {
    const { __ } = this.ctx

    return [
      ...(team?.subteams || []).map((subteam) => ({
        text: subteam.name,
        value: subteam.id
      })),
      { divider: __('subteam.divider') },
      {
        text: __('subteam.none.label'),
        hint: __('subteam.none.hint', { team }),
        value: '',
        checked: true
      }
    ]
  }

  globals.otherCountryItems = function (countries, value) {
    countries = Object.entries(countries).filter(
      ([, name]) => name !== 'United Kingdom'
    )

    return [
      {
        value: '',
        text: 'Select a country',
        disabled: true,
        ...(!value && { selected: true })
      },
      ...countries.map(([value, name]) => ({
        text: name,
        value: name,
        ...(value && { selected: value === name })
      }))
    ]
  }

  /**
   * Get location form field items
   *
   * @param {object} locations - Locations data
   * @param {string} value - Current value
   * @returns {object} Form field items
   */
  globals.locationItems = function (locations, value) {
    const type = Object.values(locations).at(1).phase
      ? 'school'
      : 'community clinic'

    return [
      {
        value: '',
        text: `Select a ${type}`,
        disabled: true,
        ...(!value && { selected: true })
      },
      ...Object.values(locations)
        .map((location) => new Location(location))
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((location) => ({
          text: location.name,
          value: location.id,
          ...(value && { selected: value === location.id }),
          ...(location.address && {
            attributes: {
              'data-hint': location.formatted.address
            }
          })
        }))
    ]
  }

  globals.timelineItems = function (auditEvents) {
    const { nunjucksEnv } = this.ctx.settings
    const timelineItems = []

    for (const auditEvent of Object.values(auditEvents)) {
      const details = []
      const contactRelationship =
        auditEvent.messageRecipient &&
        new ContactRelationship(auditEvent.messageRecipient, this.ctx.data)

      // Show the message sent to each of the recipient’s phone numbers and
      // email addresses (older events only recorded the recipient)
      const contacts =
        auditEvent.messageContacts || contactRelationship?.messageContacts || []
      for (const contact of contacts) {
        const isEmail = contact.type === ContactType.Email
        const recipient = contactRelationship?.isSensitive
          ? ''
          : ` to ${isEmail ? contact.value : formatPhoneNumber(contact.value)}`

        if (isEmail) {
          const subject = nunjucksEnv.renderString(
            en.emails.consent[auditEvent.messageTemplate].name,
            auditEvent.messageData
          )

          const body = nunjucksEnv
            .render(
              `emails/consent/${auditEvent.messageTemplate}.njk`,
              auditEvent.messageData
            )
            .replaceAll('## ', '#### ')
            .replaceAll('### ', '##### ')

          details.push({
            classes: 'app-details--notify-message',
            summary: `Email sent${recipient}`,
            html: formatMarkdown(`### ${subject}\n\n${body}`)
          })
        } else if (en.texts.consent[auditEvent.messageTemplate]?.text) {
          // Only show text messages if there’s text message content
          details.push({
            classes: 'app-details--notify-message',
            summary: `Message sent${recipient}`,
            html: formatMarkdown(
              nunjucksEnv.renderString(
                `${en.texts.consent[auditEvent.messageTemplate].text}`,
                auditEvent.messageData
              )
            )
          })
        }
      }

      timelineItems.push({
        headingText: auditEvent.name,
        isHighlightedItem: auditEvent.type === AuditEventType.SessionNote,
        isPastItem: auditEvent.isPastEvent,
        html:
          auditEvent.note &&
          `<blockquote>${auditEvent.formatted?.note}</blockquote>`,
        description: nunjucksEnv.filters.safe(
          auditEvent.formatted.programmes + auditEvent.description
        ),
        details,
        updatedFields: auditEvent.updatedFields
      })
    }

    return timelineItems
  }

  /**
   * Get user form field items
   *
   * @param {object} users - Users data
   * @param {string} value - Current value
   * @returns {object} Form field items
   */
  globals.userItems = function (users, value) {
    return [
      {
        value: '',
        text: 'Select a user',
        disabled: true,
        ...(!value && { selected: true })
      },
      ...Object.values(users)
        .map((user) => new User(user))
        .sort((a, b) => a.fullName.localeCompare(b.fullName))
        .map((user) => ({
          text: user.fullName,
          value: user.uid,
          ...(value && { selected: value === user.uid }),
          ...(user.email && {
            attributes: {
              'data-hint': user.email
            }
          })
        }))
    ]
  }

  /**
   * Get triage status form field items
   *
   * @param {Array<string>} statuses - Screening statuses
   * @returns {object} Form field items
   */
  globals.triageStatusItems = function (statuses) {
    const { __ } = this.ctx

    return Object.values(statuses).map((value) =>
      value === 'or'
        ? { divider: 'or' }
        : {
            text: __(`triage.status.${value}`),
            value
          }
    )
  }

  /**
   * Get PSD usage form field items, worded to suit a session’s programmes
   *
   * @param {import('./models.js').Session} session - Session
   * @param {string} view - the page on which this will be rendered
   * @param {boolean} [showNone] - should we include the None option?
   * @returns {Array<object>} Form field items
   */
  globals.psdUsageItems = function (session, view, showNone = true) {
    // Without the None option, there's no point asking if there's only one possible option
    if (!showNone && !session.hasPsdUsageChoice) {
      return []
    }

    // Note: the None option may be covered by other form inputs
    return session.availablePsdUsages
      .filter((psdUsage) => showNone || psdUsage !== PsdUsage.None)
      .map((psdUsage) => ({
        ...getPsdUsageText(session, psdUsage, view),
        value: psdUsage
      }))
  }

  /**
   * Get HCA protocol form field items, with options to suit a session's programmes
   *
   * @param {import('./models.js').Session} session - Session
   * @returns {Array<object>} Form field items
   */
  globals.hcaProtocolItems = function (session) {
    const items = []
    if (session.canSupportVGD) {
      items.push({
        label: i18n.__('session.protocols.hca.vgd.label'),
        value: VaccinationProtocol.VGD
      })
    }
    items.push({
      label: i18n.__('session.protocols.hca.psd.label'),
      value: VaccinationProtocol.PSD
    })
    items.push({
      divider: 'or'
    })
    items.push({
      label: i18n.__('session.protocols.hca.none.label'),
      value: ''
    })

    return items
  }

  /**
   * Inject Nunjucks generated HTML into an object requiring conditional HTML
   *
   * @param {object} object
   * @param {string} value
   * @param {string} html
   * @returns {object} Nunjucks parameters
   */
  globals.injectConditionalHtml = function (object, value, html) {
    const item = object.find((item) => item.value === value)

    if (item) {
      item.conditional = { html }
    }

    return object
  }

  /**
   * Get checkbox items for a given Enum
   *
   * @param {object} Enum - Enumerable name
   * @param {string} selected - Selected value
   * @returns {object} Checkbox items
   */
  globals.checkboxFilterItems = function (Enum, selected) {
    return Object.values(Enum)
      .sort((a, b) => a.localeCompare(b))
      .map((value) => ({
        label: value,
        value,
        checked: value === selected
      }))
  }

  /**
   * Get radio items for a given Enum
   *
   * @param {object} Enum - Enumerable name
   * @param {string} selected - Selected value
   * @param {boolean} isSorted - true to sort the values alphabetically, false to preserve enum order
   * @returns {object} Radio items
   */
  globals.radioFilterItems = function (Enum, selected, isSorted = true) {
    const values = isSorted
      ? Object.values(Enum).sort((a, b) => a.localeCompare(b))
      : Object.values(Enum)
    return [
      {
        label: 'Any',
        value: 'none',
        checked: !selected || selected === 'none'
      },
      ...values.map((value) => ({
        label: value,
        value,
        checked: value === selected
      }))
    ]
  }

  /**
   * Convert errors object to array for errorSummary component
   *
   * @param {object} errors - Error messages
   * @returns {Array} Error list
   */
  globals.errorList = function (errors) {
    const errorsList = []

    for (const [key, value] of Object.entries(errors)) {
      errorsList.push({
        text: value,
        href: `#${key}`
      })
    }

    return errorsList
  }

  /**
   * Get health answers for summary list rows
   *
   * @param {object} healthAnswers - Health answers
   * @param {string} edit - Edit link
   * @param {boolean} [isPublicFacing] - Use public-facing questions (‘your child’)
   * @param {boolean} [isYoungPerson] - Ask about ‘the young person’ (aged 16 or over)
   * @returns {Array|undefined} Parameters for summary list component
   */
  globals.healthAnswerRows = function (
    healthAnswers,
    edit,
    isPublicFacing,
    isYoungPerson
  ) {
    if (healthAnswers.length === 0) {
      return
    }

    const summaryRows = []
    for (const [key, healthAnswer] of Object.entries(healthAnswers)) {
      let html = ''

      if (Array.isArray(healthAnswer)) {
        // Answers in multiple replies
        for (const answer of Object.values(healthAnswer)) {
          html += formatHealthAnswer(answer)
        }
      } else {
        // Answer in single reply
        html += formatHealthAnswer(healthAnswer)
      }

      let keyText =
        healthQuestions[key].labelWithOptions || healthQuestions[key].label

      keyText = isPublicFacing
        ? keyText.replace('the child', 'your child')
        : keyText

      keyText = isYoungPerson
        ? formatHealthQuestionForYoungPerson(keyText)
        : keyText

      summaryRows.push({
        border: undefined,
        key: keyText,
        value: { html },
        ...(edit && {
          actions: [
            {
              href: edit.replace(`{{key}}`, camelToKebabCase(key)),
              text: 'Change',
              visuallyHiddenText: isYoungPerson
                ? formatHealthQuestionForYoungPerson(healthQuestions[key].label)
                : healthQuestions[key].label
            }
          ]
        })
      })
    }

    return summaryRows
  }

  /**
   * Inspect session data
   *
   * @param {object} data - Data to inspect
   * @param {boolean} requiresContext - Include context data
   * @returns {string} Inspected data within a `<pre>` element
   */
  globals.inspect = function (data, requiresContext = false) {
    const { filters } = this.ctx.settings.nunjucksEnv

    // Leave out the context of records, including any nested inside them
    // (like a clinic booking’s contact), unless asked for
    const json = JSON.stringify(
      data,
      (key, value) =>
        !requiresContext && key === 'context' ? undefined : value,
      2
    )

    return filters.safe(`<pre>${json}</pre>`)
  }

  /**
   * Get summaryList `row` parameter for session activity counts
   *
   * @param {string} activity - Data
   * @returns {object} `row`
   */
  globals.sessionActivityRow = function (activity) {
    const { __, __mf, account, session } = this.ctx

    const activities = {
      getConsent: {
        view: 'patients',
        key: 'patientConsent',
        value: PatientConsentStatus.NoResponse,
        ...(!session.isCompleted && { action: 'reminders' })
      },
      followUp: {
        view: 'patients',
        key: 'patientRefused',
        value: PatientRefusedStatus.FollowUp
      },
      resolveConsent: {
        view: 'patients',
        key: 'patientRefused',
        value: PatientRefusedStatus.Conflict
      },
      offerCatchUps: {
        view: 'patients',
        key: 'canBeOfferedCatchUps',
        value: true
      },
      giveInstructions: {
        view: 'instructions',
        key: 'instructionStatus',
        value: InstructionStatus.Needed,
        ...(account.canPrescribe && { action: 'give-instructions' }),
        // Count the same children as the PSDs tab and bulk add: those who are due
        // vaccination and covered by the session’s PSD settings
        getCount: () => session.activity.giveInstructions,
        // Link to a list of those same children
        extraParams: { status: PatientStatus.Due }
      },
      record: {
        view: 'record',
        key: 'record',
        value: true,
        showProgrammes: true
      }
    }

    const {
      key,
      value,
      view,
      action,
      showProgrammes,
      getCount,
      extraParams = {}
    } = activities[activity]

    let totalCount = 0
    const links = []
    if (showProgrammes) {
      for (const { nameSentenceCase, id } of session.programmes) {
        const filters = [{ [key]: value }]
        filters.push({ 'programme_id': id })

        const params = new URLSearchParams()
        params.append(key, value)
        params.append('programme_id', id)

        const count = getSessionActivityCount(session, filters)
        totalCount += count

        const label = __mf(`session.activity.${activity}.programmeCount`, {
          count,
          nameSentenceCase
        })

        if (count === 0) {
          links.push(label)
        } else if (count > 0) {
          links.push(formatLink(`${session.uri}/${view}?${params}`, label))
        }
      }
    } else {
      const filters = [{ [key]: value }]

      const params = new URLSearchParams({ [key]: value, ...extraParams })

      const count = getCount
        ? getCount()
        : getSessionActivityCount(session, filters)
      totalCount += count

      const label = __mf(`session.activity.${activity}.count`, { count })

      if (count === 0) {
        links.push(label)
      } else if (count > 0) {
        links.push(formatLink(`${session.uri}/${view}?${params}`, label))
      }
    }

    return (
      totalCount > 0 && {
        key: {
          text: __(`session.activity.${activity}.label`)
        },
        value: {
          html: links.join('<br>')
        },
        ...(action && {
          actions: {
            items: [
              {
                text: __(`session.${action}.label`),
                href: `${session.uri}/${action}`
              }
            ]
          }
        })
      }
    )
  }

  /**
   * Get vaccinator summary table row items
   *
   * @param {Session} session - Session
   * @returns {Array} Table row items
   */
  globals.vaccinationTableRows = function (session) {
    const { __, defaultBatches, data } = this.ctx

    const tableRows = []
    for (const vaccine of Object.values(session.vaccines)) {
      const defaultBatch = defaultBatches.find(
        ({ vaccine_snomed }) => vaccine_snomed === vaccine.snomed
      )
      const vaccinationCount = data?.token?.vaccinations?.[vaccine.snomed] || 0

      const defaultBatchHtml = defaultBatch
        ? `${defaultBatch.formatted.id} ${formatLink(
            `${session.uri}/default-batch/${vaccine.snomed}`,
            __('defaultBatch.visuallyHiddenText', vaccine.brand)
          )}`
        : 'Not set'

      tableRows.push([
        {
          text: vaccine.brand
        },
        {
          text: vaccinationCount
        },
        {
          html: defaultBatchHtml
        }
      ])
    }

    return tableRows
  }

  /**
   * Get tag parameters
   *
   * @param {object} status - Status
   * @param {string} [status.text] - Status text
   * @param {string} [status.html] - Status HTML
   * @param {string} [status.colour] - Status colour
   * @returns {object} Parameters
   */
  globals.statusTag = function ({ text, html, colour }) {
    return {
      text,
      html,
      ...(colour && { classes: `nhsuk-tag--${colour}` })
    }
  }

  /**
   * Describe how many clinics are scheduled for a programme
   *
   * @param {number} count - Number of clinics
   * @param {string} programmeName - Programme name, as used in a sentence
   * @returns {string} Clinic count hint
   */
  globals.clinicCountHint = function (count, programmeName) {
    const { __mf } = this.ctx

    return __mf('clinicInvitation.clinicCount', { count, programmeName })
  }

  /**
   * Get summaryList `rows` parameters
   *
   * @param {object} data - Data
   * @param {object} rows - Row configuration
   * @returns {object} `rows`
   */
  globals.summaryRows = function (data, rows) {
    const { __ } = this.ctx
    const summaryRows = []

    for (const key in rows) {
      // Support conditional rows via `if condition else none` in Nunjucks (as well as
      // undefined in the formattedValue look-up)
      if (rows[key] === null) {
        continue
      }

      // Default to an explicitly set value for this row
      let value = rows[key]?.value

      // Fall back to a formatted value from the data object
      if (value === undefined) {
        value = data?.formatted?.[key]
      }

      // Last chance is the raw value from the data object's field
      if (value === undefined) {
        value = data?.[key]
      }

      if (Array.isArray(value) && value?.length === 0) {
        // Handle empty arrays
        value = 'None selected'
      }

      if (typeof value !== 'undefined' && value !== 0 && value?.length !== 0) {
        // Handle falsy values
        if (value === false) {
          value = 'No'
        }

        // Handle truthy values
        if (value === true) {
          value = 'Yes'
        }

        const label = rows[key].label || __(`${data.ns}.${key}.label`)
        const changeText = rows[key].changeText || __(`actions.change`)
        const changeLabel = rows[key].changeLabel || _.lowerFirst(label)
        const href = rows[key].href
        const fallbackValue = href
          ? `<a href="${href}">Add ${changeLabel}</a>`
          : 'Not provided'

        summaryRows.push({
          border: true,
          key: label,
          value: {
            classes: rows[key]?.classes,
            html: value ? String(value) : fallbackValue
          },
          actions: href &&
            value && [
              {
                href,
                text: changeText,
                visuallyHiddenText: changeLabel
              }
            ]
        })
      }
    }

    return summaryRows
  }

  return globals
}

/**
 * @import { Session } from './models.js'
 */
