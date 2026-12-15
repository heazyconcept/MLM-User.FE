import {
  Component,
  DestroyRef,
  inject,
  OnInit,
  signal,
  ChangeDetectionStrategy,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import {
  MerchantService,
  type MerchantOrder,
  type OrderStatus,
} from '../../../services/merchant.service';
import { StatusBadgeComponent } from '../../../components/status-badge/status-badge.component';
import {
  marketplaceBadgeClass,
  marketplaceSourceLabel,
} from '../../../core/utils/order-marketplace.util';

@Component({
  selector: 'app-merchant-orders',
  imports: [CommonModule, RouterLink, FormsModule, StatusBadgeComponent],
  templateUrl: './merchant-orders.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MerchantOrdersComponent implements OnInit {
  private merchantService = inject(MerchantService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private destroyRef = inject(DestroyRef);

  orders = this.merchantService.orders;
  ordersTotal = this.merchantService.ordersTotal;
  usernameSearchClientSide = this.merchantService.ordersUsernameSearchClientSide;
  loading = this.merchantService.loading;
  error = this.merchantService.error;

  statusFilter = signal('');
  /** Draft value in the search input */
  usernameDraft = signal('');
  /** Last submitted username filter (server-side) */
  appliedUsername = signal('');
  currentPage = signal(1);
  readonly pageSize = 20;

  readonly orderStatuses: OrderStatus[] = [
    'ASSIGNED_TO_MERCHANT',
    'READY_FOR_PICKUP',
    'PICKED_UP',
    'OFFLINE_DELIVERY_REQUESTED',
    'DELIVERED',
    'COMPLETED',
    'CANCELLED',
    'SENT',
    'PAID',
  ];

  ngOnInit(): void {
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      const status = params.get('status') ?? '';
      const normalized =
        status && this.orderStatuses.includes(status as OrderStatus) ? status : '';
      const username = this.normalizeUsernameParam(params.get('username') ?? '');
      this.statusFilter.set(normalized);
      this.appliedUsername.set(username);
      this.usernameDraft.set(username);
      this.currentPage.set(1);
      this.loadOrders();
    });
  }

  loadOrders(): void {
    const offset = (this.currentPage() - 1) * this.pageSize;
    const status = this.statusFilter() as OrderStatus | '';
    const username = this.appliedUsername();
    this.merchantService.fetchOrders({
      status: status || undefined,
      username: username || undefined,
      limit: this.pageSize,
      offset,
    });
  }

  onSearch(): void {
    const username = this.normalizeUsernameParam(this.usernameDraft());
    this.appliedUsername.set(username);
    this.currentPage.set(1);
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: username ? { username } : { username: null },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  onSearchSubmit(event: Event): void {
    event.preventDefault();
    this.onSearch();
  }

  clearUsernameSearch(): void {
    this.usernameDraft.set('');
    this.appliedUsername.set('');
    this.currentPage.set(1);
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { username: null },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  hasUsernameFilter(): boolean {
    return this.appliedUsername().length > 0;
  }

  private normalizeUsernameParam(value: string): string {
    return value.trim().replace(/^@+/, '');
  }

  onStatusFilterChange(status: string): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: status ? { status } : { status: null },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  nextPage(): void {
    if (this.currentPage() * this.pageSize < this.ordersTotal()) {
      this.currentPage.update((p) => p + 1);
      this.loadOrders();
    }
  }

  prevPage(): void {
    if (this.currentPage() > 1) {
      this.currentPage.update((p) => p - 1);
      this.loadOrders();
    }
  }

  getStatusLabel(status: OrderStatus): string {
    return this.merchantService.getStatusLabel(status);
  }

  formatCurrency(amount: number, currency: string): string {
    return this.merchantService.formatCurrency(amount, currency);
  }

  formatDate(iso: string): string {
    return new Date(iso).toLocaleDateString('en-NG', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  getFulfilmentLabel(mode: string): string {
    return mode === 'PICKUP' ? 'Pickup' : 'Delivery';
  }

  getBuyerUsername(order: MerchantOrder): string {
    return order.buyerUsername ?? order.user.username ?? order.user.email;
  }

  getBuyerPhone(order: MerchantOrder): string | null {
    return order.buyerPhone ?? order.user.phone ?? null;
  }

  getProductSummary(order: MerchantOrder): string {
    if (!order.items.length) return 'No items';
    return order.items
      .map((item) => `${item.productName} × ${item.quantity}`)
      .join(', ');
  }

  getSourceLabel(order: MerchantOrder): string {
    return marketplaceSourceLabel(order);
  }

  getSourceBadgeClass(order: MerchantOrder): string {
    return marketplaceBadgeClass(order.channel);
  }
}
