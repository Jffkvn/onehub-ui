import type { OrganisationPerson } from './api'

// These employee IDs identify the prepared Egypro demo roster. Other rosters use
// their saved reporting lines directly.
const demoLeaders = [
  'd9b4d591-e621-4ac1-9085-d3c5cdbc0f5f', // MD
  '0c6ba4ee-31e5-424f-9f6e-21465f6b6d69', // CFO
  '7f368d4d-f729-4533-bac5-f6838105486b', // HR
  'b01422bc-f67c-4f3f-a4ec-6d42908ec102', // Projects
  'ea469a0b-31d8-4fdd-9973-a678bb660d3b', // Warehouse
  'e274d210-8bcd-4ac2-8b6e-f0756da53819', // Office administration
  '553a8b85-d3c9-43a6-9476-7a928f6e74b3', // Tower
  'f3127b57-470d-46e6-b5f1-c34b96f8ed2e', // Fixed internet field team
]

export function getDemoOrganisation(employees: OrganisationPerson[]): OrganisationPerson[] | null {
  const byId = new Map(employees.map((person) => [person.id, person]))
  const [md, cfo, hr, projects, warehouse, office, tower, field] = demoLeaders.map((id) => byId.get(id))
  if (!md?.is_top_level || !cfo?.is_top_level || !hr || !projects || !warehouse || !office || !tower || !field) {
    return null
  }

  // Choose from the seeded cohorts so saved manager changes cannot reshuffle the demo.
  const sorted = [...employees].sort((a, b) => a.id.localeCompare(b.id))
  const warehouseAssistant = sorted.find((person) =>
    person.department === 'Warehouse Operations (Demo)' && person.title === 'Warehouse Assistant')
  const towerTeam = sorted.filter((person) =>
    person.department === 'Business Support (Demo)' && person.title === 'Operations Assistant').slice(0, 4)
  const technicians = sorted.filter((person) =>
    (person.department === 'Fibre Installations (Demo)' && person.title === 'Fibre Installation Technician') ||
    (person.department === 'Fibre Maintenance (Demo)' && person.title === 'Fibre Maintenance Technician'))

  if (!warehouseAssistant || towerTeam.length < 4 || technicians.length < 8) return null

  const fixedInternet = 'Fixed Internet Service'
  const towerConstruction = 'Tower Construction'
  const fieldTeam = technicians.slice(0, 5)
  const [desk, ...intake] = technicians.slice(5, 8)
  return [
    md,
    cfo,
    { ...hr, manager_id: cfo.id, is_top_level: false },
    { ...office, manager_id: hr.id, is_top_level: false },
    { ...projects, name: 'Julia Moore', title: 'Head of Projects', manager_id: md.id, is_top_level: false },
    { ...warehouse, department: 'Warehouse', manager_id: cfo.id, is_top_level: false },
    { ...warehouseAssistant, department: 'Warehouse', manager_id: warehouse.id, is_top_level: false },
    { ...tower, title: 'Tower Project Coordinator', department: towerConstruction, manager_id: projects.id, is_top_level: false },
    ...towerTeam.map((person) => ({
      ...person, title: 'Tower Project Coordinator', department: towerConstruction, manager_id: tower.id, is_top_level: false,
    })),
    { ...desk, title: 'Service Desk Coordinator', department: fixedInternet, manager_id: projects.id, is_top_level: false },
    ...intake.map((person) => ({
      ...person, title: 'Service Desk Agent', department: fixedInternet, manager_id: desk.id, is_top_level: false,
    })),
    { ...field, title: 'Service Technician Coordinator', department: fixedInternet, manager_id: projects.id, is_top_level: false },
    ...fieldTeam.map((person) => ({
      ...person, title: 'Fiber Field Technician', department: fixedInternet, manager_id: field.id, is_top_level: false,
    })),
  ]
}
