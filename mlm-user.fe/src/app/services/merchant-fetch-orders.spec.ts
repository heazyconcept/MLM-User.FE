import { TestBed } from '@angular/core/testing';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { provideHttpClient } from '@angular/common/http';
import { describe, beforeEach, it, afterEach } from 'vitest';
import { MerchantService } from './merchant.service';
import { ApiService } from './api.service';
import { UserService } from './user.service';
import { environment } from '../../environments/environment';

describe('MerchantService.fetchOrders', () => {
  let service: MerchantService;
  let httpMock: HttpTestingController;
  const baseUrl = environment.apiUrl;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        MerchantService,
        ApiService,
        {
          provide: UserService,
          useValue: {
            displayCurrency: () => 'NGN',
            markAsMerchant: () => undefined,
          },
        },
      ],
    });

    service = TestBed.inject(MerchantService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('sends username query param when filtering by buyer', () => {
    service.fetchOrders({ username: '@nnekasor', limit: 20, offset: 0 });

    const req = httpMock.expectOne(
      (r) =>
        r.url === `${baseUrl}/merchants/orders` &&
        r.params.get('username') === 'nnekasor' &&
        r.params.get('limit') === '20' &&
        r.params.get('offset') === '0',
    );
    req.flush({ orders: [], total: 0, limit: 20, offset: 0 });
  });
});