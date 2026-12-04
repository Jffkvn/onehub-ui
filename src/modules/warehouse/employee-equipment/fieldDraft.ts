export function validateFieldQuantity(value: string, available: number, routerAllowance: number | null) {
  const quantity = Number(value)
  if (!Number.isInteger(quantity) || quantity < 1) return 'Enter a positive whole quantity.'
  if (routerAllowance === null) {
    if (quantity > available) return `Only ${available} available. Reduce the quantity to continue.`
    return ''
  }
  if (routerAllowance <= 0) {
    return 'You already have five routers in your allowance, so you can’t request more right now.'
  }
  if (available <= 0) {
    return 'Only 0 available in stock.'
  }
  const maxAllowed = Math.min(available, routerAllowance, 5)
  if (quantity <= maxAllowed) return ''
  if (routerAllowance >= 5 && available >= 5) {
    return 'You can’t request more than five routers.'
  }
  if (available <= routerAllowance) {
    return `Only ${available} available in stock — you can request up to ${available} ${available === 1 ? 'router' : 'routers'}.`
  }
  return `You can request up to ${routerAllowance} more ${routerAllowance === 1 ? 'router' : 'routers'} (${routerAllowance} remaining in your five-router allowance).`
}
