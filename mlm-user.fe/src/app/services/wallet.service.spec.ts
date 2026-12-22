import { TestBed } from '@angular/core/testing';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { provideHttpClient } from '@angular/common/http';
import { describe, beforeEach, it, expect, afterEach, vi } from 'vitest';
import { WalletService, type FundTransferRequest } from './wallet.service';
import { ApiService } from './api.service';
import { ModalService } from './modal.service';
import { environment } from '../../environments/environment';

describe('WalletService', () => {
  let service: WalletService;
  let httpMock: HttpTestingController;
  let modalService: ModalService;
  const baseUrl = environment.apiUrl;

  const fundTransferRequest: FundTransferRequest = {
    recipientUsername: 'janedoe',
    fromWalletType: 'CASH',
    toWalletType: 'VOUCHER',
    amount: 5000,
    currency: 'NGN',
    pin: '1234',
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), WalletService, ApiService],
    });

    service = TestBed.inject(WalletService);
    httpMock = TestBed.inject(HttpTestingController);
    modalService = TestBed.inject(ModalService);
    vi.spyOn(modalService, 'open');
  });

  afterEach(() => {
    httpMock.verify();
    vi.restoreAllMocks();
  });

  function flushWalletRefresh(): void {
    const withdrawalsReq = httpMock.expectOne(
      (req) => req.url.includes('withdrawals') && req.method === 'GET',
    );
    withdrawalsReq.flush({ items: [] });

    const walletsReq = httpMock.expectOne((req) => req.url.includes('wallets') && req.method === 'GET');
    walletsReq.flush({
      cashWallet: { currency: 'NGN', balance: 7000, status: 'ACTIVE' },
      registrationWallet: { currency: 'NGN', balance: 1000, status: 'ACTIVE' },
      voucherWallet: { currency: 'NGN', balance: 0, status: 'ACTIVE' },
      autoshipWallet: { currency: 'NGN', balance: 0, status: 'ACTIVE' },
    });
  }

  it('should POST /wallets/fund-transfer with the request body', () => {
    service.fundTransfer(fundTransferRequest).subscribe((response) => {
      expect(response.transferId).toBe('transfer-123');
    });

    const req = httpMock.expectOne(`${baseUrl}/wallets/fund-transfer`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual(fundTransferRequest);
    req.flush({
      transferId: 'transfer-123',
      amount: 5000,
      feeAmount: 250,
      netAmount: 4750,
      feeRate: 0.05,
    });

    flushWalletRefresh();

    expect(modalService.open).toHaveBeenCalledWith(
      'success',
      'Transfer Completed',
      '₦4,750.00 was credited to the destination. Reference: transfer-123',
      '/wallet',
    );
  });

  it('should format insufficient balance JSON errors for fund transfer', () => {
    const insufficientMessage = JSON.stringify({
      error: 'Insufficient balance',
      fromWalletType: 'CASH',
      toWalletType: 'VOUCHER',
      currency: 'NGN',
      requestedDisplayAmount: 5000,
      requiredAmountBase: 5,
      availableBalanceBase: 2.5,
      availableDisplayAmount: 2500,
    });

    service.fundTransfer(fundTransferRequest).subscribe({
      next: () => expect.unreachable('should have failed'),
      error: (err) => {
        expect(err.isIncorrectPin).toBeFalsy();
        expect(err.friendlyMessage).toBe(
          'Insufficient balance. Available: ₦2,500.00 (requested: ₦5,000.00).',
        );
      },
    });

    const req = httpMock.expectOne(`${baseUrl}/wallets/fund-transfer`);
    req.flush(
      { statusCode: 400, message: insufficientMessage, error: 'Bad Request' },
      { status: 400, statusText: 'Bad Request' },
    );

    expect(modalService.open).toHaveBeenCalledWith(
      'error',
      'Fund Transfer Failed',
      'Insufficient balance. Available: ₦2,500.00 (requested: ₦5,000.00).',
    );
  });

  it('should not open an error modal for incorrect transaction PIN', () => {
    service.fundTransfer(fundTransferRequest).subscribe({
      next: () => expect.unreachable('should have failed'),
      error: (err) => {
        expect(err.isIncorrectPin).toBe(true);
        expect(err.friendlyMessage).toBe('Incorrect transaction PIN.');
      },
    });

    const req = httpMock.expectOne(`${baseUrl}/wallets/fund-transfer`);
    req.flush(
      { statusCode: 400, message: 'Incorrect transaction PIN.', error: 'Bad Request' },
      { status: 400, statusText: 'Bad Request' },
    );

    expect(modalService.open).not.toHaveBeenCalled();
  });

  it('should map impersonation blocked errors during fund transfer', () => {
    service.fundTransfer(fundTransferRequest).subscribe({
      next: () => expect.unreachable('should have failed'),
      error: (err) => {
        expect(err.friendlyMessage).toBe('Action disabled during impersonation.');
      },
    });

    const req = httpMock.expectOne(`${baseUrl}/wallets/fund-transfer`);
    req.flush(
      {
        statusCode: 403,
        error: 'IMPERSONATION_ACTION_BLOCKED',
        code: 'IMPERSONATION_ACTION_BLOCKED',
        message: 'Blocked',
      },
      { status: 403, statusText: 'Forbidden' },
    );

    expect(modalService.open).toHaveBeenCalledWith(
      'error',
      'Fund Transfer Failed',
      'Action disabled during impersonation.',
    );
  });

  it('should show the API message for pending withdrawal 403 errors', () => {
    service
      .withdraw({
        currency: 'NGN',
        amount: 5000,
        bankName: 'GTBank',
        accountNumber: '0123456789',
        accountName: 'Test User',
        pin: '1234',
      })
      .subscribe({
        next: () => expect.unreachable('should have failed'),
        error: () => {},
      });

    const req = httpMock.expectOne(`${baseUrl}/withdrawals/request`);
    req.flush(
      {
        statusCode: 403,
        error: 'Forbidden',
        message: ['You have a pending withdrawal request. Please wait for it to be processed.'],
        path: '/withdrawals/request',
      },
      { status: 403, statusText: 'Forbidden' },
    );

    expect(modalService.open).toHaveBeenCalledWith(
      'error',
      'Withdrawal Failed',
      'You have a pending withdrawal request. Please wait for it to be processed.',
    );
  });

  it('should POST /wallets/transfer and credit the destination net amount', () => {
    service
      .transferBetweenWallets({
        fromWalletType: 'CASH',
        toWalletType: 'VOUCHER',
        amount: 20000,
        currency: 'NGN',
      })
      .subscribe((response) => {
        expect(response.netAmount).toBe(19000);
        expect(response.feeAmount).toBe(1000);
      });

    const req = httpMock.expectOne(`${baseUrl}/wallets/transfer`);
    expect(req.request.body.amount).toBe(20000);
    req.flush({
      transferId: 'tr-cash-1',
      amount: 20000,
      feeAmount: 1000,
      netAmount: 19000,
      feeRate: 0.05,
    });

    flushWalletRefresh();

    expect(modalService.open).toHaveBeenCalledWith(
      'success',
      'Transfer Successful',
      '₦19,000.00 was credited to your Product Voucher wallet.',
      '/wallet',
    );
  });

  it('should detect locked cash wallets from GET /wallets', () => {
    service.fetchWallets().subscribe();

    const withdrawalsReq = httpMock.expectOne(
      (req) => req.url.includes('withdrawals') && req.method === 'GET',
    );
    withdrawalsReq.flush({ items: [] });

    const walletsReq = httpMock.expectOne((req) => req.url.includes('wallets') && req.method === 'GET');
    walletsReq.flush({
      cashWallet: { currency: 'NGN', balance: 12000, status: 'LOCKED' },
      registrationWallet: { currency: 'NGN', balance: 5000, status: 'ACTIVE' },
      voucherWallet: { currency: 'NGN', balance: 0, status: 'ACTIVE' },
      autoshipWallet: { currency: 'NGN', balance: 0, status: 'ACTIVE' },
    });

    expect(service.isCashWalletLocked('NGN')).toBe(true);
  });
});
