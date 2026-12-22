import type { ConfirmationService } from 'primeng/api';
import {
  formatCashoutConfirmMessage,
  formatTransferConfirmMessage,
} from './cashout-charge.util';

export function confirmCashoutCharge(
  confirmationService: ConfirmationService,
  options: {
    amount: number;
    feeRate: number;
    currency: 'NGN' | 'USD';
    header?: string;
    accept: () => void;
  },
): void {
  confirmationService.confirm({
    header: options.header ?? 'Confirm cash out',
    message: formatCashoutConfirmMessage(options.amount, options.feeRate, options.currency),
    icon: 'pi pi-wallet',
    acceptLabel: 'Confirm',
    rejectLabel: 'Cancel',
    accept: options.accept,
  });
}

export function confirmTransferCharge(
  confirmationService: ConfirmationService,
  options: {
    amount: number;
    feeRate: number;
    currency: 'NGN' | 'USD';
    header?: string;
    accept: () => void;
  },
): void {
  confirmationService.confirm({
    header: options.header ?? 'Confirm transfer',
    message: formatTransferConfirmMessage(options.amount, options.feeRate, options.currency).replaceAll(
      '\n',
      '<br>',
    ),
    icon: 'pi pi-wallet',
    acceptLabel: 'Confirm',
    rejectLabel: 'Cancel',
    accept: options.accept,
  });
}
