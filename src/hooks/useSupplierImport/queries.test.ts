import fs from 'node:fs'
import path from 'node:path'

import { buildSchema, type DocumentNode, validate } from 'graphql'

import * as queries from './queries'

// El contrato vive en el servidor: la comprobación corre donde los dos proyectos están juntos (el equipo de desarrollo).
const CONTRACT = path.resolve(__dirname, '../../../../front-back-server/src/modules/supplier_imports/interfaces/graphql/supplier-imports.gql')
const check = fs.existsSync(CONTRACT) ? it : it.skip

check('cada operación cumple el contrato del servidor', () => {
  const schema = buildSchema(fs.readFileSync(CONTRACT, 'utf8'))
  for (const [name, document] of Object.entries(queries) as Array<[string, DocumentNode]>) {
    expect([name, validate(schema, document).map(error => error.message)]).toEqual([name, []])
  }
})
