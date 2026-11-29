import { evaluateOperation, type OperationPolicyView } from './index'

const policy = (kind: OperationPolicyView['kind'], anyOf: string[] = []): OperationPolicyView =>
  ({ name: 'op', type: 'QUERY', kind, anyOf })

const cashier = { isOwner: false, permissions: { orders: ['read', 'create'] as const } } as never
const owner = { isOwner: true, permissions: {} } as never

describe('evaluateOperation', () => {
  it('replica la política del backend', () => {
    expect(evaluateOperation(policy('permission', ['orders.create']), cashier)).toBe('allow')
    expect(evaluateOperation(policy('permission', ['finance.read', 'orders.read']), cashier)).toBe('allow')
    expect(evaluateOperation(policy('permission', ['finance.read']), cashier)).toBe('deny')
    expect(evaluateOperation(policy('permission', ['finance.read']), owner)).toBe('allow')
    expect(evaluateOperation(policy('owner'), cashier)).toBe('deny')
    expect(evaluateOperation(policy('owner'), owner)).toBe('allow')
    expect(evaluateOperation(policy('deny'), owner)).toBe('deny')
    expect(evaluateOperation(policy('member'), null)).toBe('deny')
    expect(evaluateOperation(policy('public'), null)).toBe('allow')
  })

  it('las operaciones no declaradas son desconocidas (no se bloquean)', () => {
    expect(evaluateOperation(undefined, cashier)).toBe('unknown')
  })
})
