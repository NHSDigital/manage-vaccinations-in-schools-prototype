/**
 * Type definitions for the demo/test scenario system used by `npm run create-data`.
 *
 * This file exists purely for JSDoc `@typedef`s - nothing here runs.
 */

/**
 * @typedef {object} ScenarioLink
 * @property {string} label - What this links to, e.g. "Session: scheduled flu clinic"
 * @property {string} href - URL to link to, usually read straight off a model's `.uri` getter
 * @property {string} [group] - Name of the group to show this link in, e.g. "Triage expiry". Links
 *   with the same group are shown together, in the order each group first appears
 * @property {Array<ResearchTag>} [researchTags] - Research sessions to include this link in
 */

/**
 * @typedef {object} ResearchTag
 * @property {ResearchSessionTag} tag - Research session to include the link in, e.g.
 *   `ResearchSessionTag.ConsentExpiry` (see `lib/scenarios/research-sessions.js`)
 * @property {string} [label] - Participant-facing text for the link in this research session,
 *   if it should be different from the link's own label
 */

/**
 * @typedef {object} ScenarioResult
 * @property {string} [startUrl] - The best page to start from when testing this scenario.
 * @property {Array<ScenarioLink>} [links] - Links to the key models this scenario created
 */

/**
 * @callback ScenarioRun
 * @param {object} context - The global context
 * @param {SharedResources} shared - Models built up front and shared across scenarios
 * @returns {ScenarioResult|void}
 */

/**
 * @typedef {object} Scenario
 * @property {string} name - Human-readable name, to be shown on the scenarios page, etc.
 * @property {string} description - What this sets up and why (probably UR-focused)
 * @property {ScenarioRun} run - Callback to create this scenario's data
 */

/**
 * @typedef {object} SharedResources
 * @property {School} fluPrimarySchool - A school set up for flu scenarios
 * @property {School} hpvSecondarySchool - A school set up for HPV scenarios
 * @property {School} doublesSecondarySchool - A school set up for Doubles scenarios
 * @property {School} consentExpirySecondarySchool - A school set up for consent expiry scenarios
 * @property {School} consentRequestsSecondarySchool - A school set up for consent request scenarios
 * @property {User} nurse - The nurse user used throughout `create-data`
 */

export {}

/**
 * @import { School, User } from '../../app/models.js'
 * @import { ResearchSessionTag } from './research-sessions.js'
 */
