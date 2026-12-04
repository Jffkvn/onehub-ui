export function validateFieldQuantity(value: string, available: number, routerAllowance: number | null) {
  const quantity = Number(value)
  if (!Number.isInteger(quantity) || quantity < 1) return 'Enter a positive whole quantity.'
  if (quantity > available) return `Only ${available} available. Reduce the quantity to continue.`
  if (routerAllowance !== null && quantity > routerAllowance) {
    return routerAllowance === 0 ? 'Your five-router allowance is full.' : `You can request ${routerAllowance} more routers.`
  }
  return ''
}
