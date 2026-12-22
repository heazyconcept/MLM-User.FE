import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { ConfirmationService } from 'primeng/api';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { AuthService } from '../../../services/auth.service';
import { CashoutPolicyService } from '../../../services/cashout-policy.service';
import { UserService } from '../../../services/user.service';
import { WalletService } from '../../../services/wallet.service';
import { LegacyAddFundsComponent } from './legacy-add-funds.component';

describe('LegacyAddFundsComponent cashout charge', () => {
  function create() {
    const transferBetweenWallets = vi.fn().mockReturnValue(of({ transferId: 'tr-1' }));

    TestBed.configureTestingModule({
      imports: [LegacyAddFundsComponent],
      providers: [
        ConfirmationService,
        provideRouter([]),
        { provide: AuthService, useValue: { impersonation: signal(null) } },
        { provide: UserService, useValue: { displayCurrency: signal('NGN') } },
        {
          provide: WalletService,
          useValue: {
            allWallets: signal([
              {
                id: '1',
                currency: 'NGN',
                balance: 20000,
                cashBalance: 20000,
                voucherBalance: 0,
                autoshipBalance: 0,
                registrationBalance: 8000,
              },
            ]),
            fetchWallets: vi.fn().mockReturnValue(of([])),
            transferBetweenWallets,
          },
        },
        {
          provide: CashoutPolicyService,
          useValue: {
            getPolicy: vi.fn().mockReturnValue(
              of({
                feeRate: 0.05,
                voucherLimitNgn: 10000,
                voucherBalanceNgn: 0,
                canCashout: true,
                blockReason: null,
                payoutNotice: 'Notice',
              }),
            ),
          },
        },
      ],
    });

    const fixture = TestBed.createComponent(LegacyAddFundsComponent);
    fixture.componentRef.setInput('destination', 'LEGACY_VOUCHER');
    const confirm = vi.spyOn(TestBed.inject(ConfirmationService), 'confirm');
    fixture.detectChanges();
    return { fixture, transferBetweenWallets, confirm };
  }

  it('shows charge lines for Cash and hides them for Registration', () => {
    const { fixture } = create();
    const component = fixture.componentInstance;

    component.transferForm.patchValue({ fromWalletType: 'CASH', amount: 20000 });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[data-testid="transfer-charge-preview"]')).not.toBeNull();

    component.transferForm.patchValue({ fromWalletType: 'REGISTRATION', amount: 2000 });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[data-testid="transfer-charge-preview"]')).toBeNull();
  });

  it('confirms Cash funding and submits the typed amount', () => {
    const { fixture, transferBetweenWallets, confirm } = create();
    const component = fixture.componentInstance;
    component.transferForm.patchValue({ fromWalletType: 'CASH', amount: 20000 });
    fixture.detectChanges();

    component.transfer();
    expect(transferBetweenWallets).not.toHaveBeenCalled();
    const options = confirm.mock.calls[0][0] as { accept: () => void };
    options.accept();
    expect(transferBetweenWallets).toHaveBeenCalledWith(
      expect.objectContaining({ amount: 20000, fromWalletType: 'CASH' }),
    );
  });
});
