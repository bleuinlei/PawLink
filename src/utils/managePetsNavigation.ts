export type ManagePetsStatusFilter = 'All' | 'Available' | 'Pending' | 'Adopted';

let nextManagePetsStatus: ManagePetsStatusFilter | null = null;

export function setNextManagePetsStatus(status: ManagePetsStatusFilter | null) {
  nextManagePetsStatus = status;
}

export function consumeNextManagePetsStatus(): ManagePetsStatusFilter | null {
  const value = nextManagePetsStatus;
  nextManagePetsStatus = null;
  return value;
}