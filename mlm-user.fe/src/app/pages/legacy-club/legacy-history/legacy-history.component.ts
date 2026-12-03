import {
  Component,
  ChangeDetectionStrategy,
  OnInit,
  inject,
  signal,
  computed,
} from '@angular/core';
import { CommonModule, DatePipe } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { SkeletonModule } from 'primeng/skeleton';
import { LegacyClubService } from '../../../services/legacy-club.service';
import {
  LegacyHistoryFilter,
  LegacyHistoryItem,
  LegacyHistoryKind,
  isLegacyMember,
} from '../../../core/models/legacy-club.models';
import {
  filterLegacyHistoryItems,
  isMembershipHistoryKind,
  ledgerItemToHistoryItem,
  legacyHistoryCategoryLabel,
  mergeLegacyHistoryItems,
} from '../../../core/utils/legacy-history.util';
import { LegacyPageShellComponent } from '../components/legacy-page-shell.component';
import { LegacyPageHeaderComponent } from '../components/legacy-page-header.component';

const FILTER_TABS: { id: LegacyHistoryFilter; label: string }[] = [
  { id: 'ALL', label: 'All' },
  { id: 'MEMBERSHIP', label: 'Membership' },
  { id: 'ACCOUNT', label: 'Account' },
];

@Component({
  selector: 'app-legacy-history',
  imports: [
    CommonModule,
    DatePipe,
    RouterLink,
    ButtonModule,
    SkeletonModule,
    LegacyPageShellComponent,
    LegacyPageHeaderComponent,
  ],
  templateUrl: './legacy-history.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LegacyHistoryComponent implements OnInit {
  private legacyClub = inject(LegacyClubService);
  private router = inject(Router);

  readonly filterTabs = FILTER_TABS;
  readonly pageSizeOptions = [10, 20, 50];
  readonly skeletonRows = [1, 2, 3, 4, 5];

  loading = signal(true);
  loadingMore = signal(false);
  error = signal<string | null>(null);
  filter = signal<LegacyHistoryFilter>('ALL');
  membershipItems = signal<LegacyHistoryItem[]>([]);
  ledgerItems = signal<LegacyHistoryItem[]>([]);
  nextCursor = signal<string | null>(null);
  unifiedFeed = signal(false);

  page = signal(1);
  pageSize = signal(10);

  displayItems = computed(() =>
    this.unifiedFeed()
      ? this.membershipItems()
      : mergeLegacyHistoryItems(this.membershipItems(), this.ledgerItems()),
  );

  visibleItems = computed(() => filterLegacyHistoryItems(this.displayItems(), this.filter()));

  displayedItems = computed(() => {
    const start = (this.page() - 1) * this.pageSize();
    return this.visibleItems().slice(start, start + this.pageSize());
  });

  totalPages = computed(() =>
    Math.max(1, Math.ceil(this.visibleItems().length / this.pageSize())),
  );

  canGoPrevious = computed(() => this.page() > 1);

  canGoNext = computed(() => this.page() < this.totalPages());

  tabDescription = computed(() => {
    const tab = this.filter();
    if (tab === 'MEMBERSHIP') {
      return 'Join, upgrade, reactivation, and commission events tied to your Legacy membership.';
    }
    if (tab === 'ACCOUNT') {
      return 'Transfers, withdrawals, admin adjustments, and other Legacy cashout account activity.';
    }
    return 'View Legacy membership and account activity in one place. Product PV stays on PV history.';
  });

  ngOnInit(): void {
    this.legacyClub.loadMe().subscribe({
      next: (me) => {
        if (!isLegacyMember(me)) {
          void this.router.navigate(['/legacy']);
          return;
        }
        this.loadInitial();
      },
    });
  }

  setFilter(value: LegacyHistoryFilter): void {
    if (this.filter() === value) return;
    this.filter.set(value);
    this.page.set(1);
  }

  isCredit(item: LegacyHistoryItem): boolean {
    return item.direction === 'CREDIT';
  }

  categoryLabel(kind: LegacyHistoryKind): string {
    return legacyHistoryCategoryLabel(kind);
  }

  formatAmount(item: LegacyHistoryItem): string {
    const sign = item.direction === 'CREDIT' ? '+' : '-';
    const sym = item.currency === 'USD' ? '$' : '₦';
    const n = new Intl.NumberFormat('en-NG', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(item.amount);
    return `${sign}${sym}${n}`;
  }

  exportCsv(): void {
    const headers = ['Date', 'Description', 'Category', 'Type', 'Amount', 'Status'];
    const rows = this.visibleItems().map((item) => [
      new Date(item.at).toISOString(),
      item.subtitle ? `${item.title} — ${item.subtitle}` : item.title,
      this.categoryLabel(item.kind),
      this.isCredit(item) ? 'Credit' : 'Debit',
      this.formatAmount(item),
      'Completed',
    ]);

    const escape = (value: string) => {
      const v = String(value ?? '');
      if (v.includes(',') || v.includes('"') || v.includes('\n')) {
        return `"${v.replace(/"/g, '""')}"`;
      }
      return v;
    };

    const csv = [headers, ...rows]
      .map((row) => row.map((cell) => escape(String(cell))).join(','))
      .join('\n');

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `legacy-history-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  onPageSizeChange(event: Event): void {
    const size = Number((event.target as HTMLSelectElement).value);
    if (!Number.isFinite(size) || size <= 0) return;
    this.pageSize.set(size);
    this.page.set(1);
  }

  previousPage(): void {
    if (this.page() > 1) {
      this.page.update((p) => p - 1);
    }
  }

  nextPage(): void {
    if (this.page() < this.totalPages()) {
      this.page.update((p) => p + 1);
      return;
    }
    const cursor = this.nextCursor();
    if (!cursor || this.loadingMore() || this.unifiedFeed()) {
      return;
    }
    this.fetchMoreLedger(cursor, true);
  }

  showingFrom(): number {
    const from = (this.page() - 1) * this.pageSize() + 1;
    return this.visibleItems().length === 0 ? 0 : from;
  }

  showingTo(): number {
    return Math.min(this.visibleItems().length, this.page() * this.pageSize());
  }

  totalRecords(): number {
    return this.visibleItems().length;
  }

  private loadInitial(): void {
    this.loading.set(true);
    this.error.set(null);

    this.legacyClub.getHistory().subscribe({
      next: (membership) => {
        const hasUnifiedLedger = membership.items.some(
          (item) => item.title && !isMembershipHistoryKind(item.kind),
        );

        if (hasUnifiedLedger) {
          this.unifiedFeed.set(true);
          this.membershipItems.set(membership.items);
          this.ledgerItems.set([]);
          this.nextCursor.set(membership.nextCursor ?? null);
          this.loading.set(false);
          return;
        }

        this.membershipItems.set(membership.items);
        this.legacyClub.getCashout({ limit: 50 }).subscribe({
          next: (cashout) => {
            this.ledgerItems.set(cashout.items.map((row) => ledgerItemToHistoryItem(row)));
            this.nextCursor.set(cashout.nextCursor);
            this.loading.set(false);
          },
          error: () => {
            this.ledgerItems.set([]);
            this.loading.set(false);
          },
        });
      },
      error: () => {
        this.error.set('Could not load history.');
        this.loading.set(false);
      },
    });
  }

  private fetchMoreLedger(cursor: string, advancePage: boolean): void {
    this.loadingMore.set(true);
    this.legacyClub.getCashout({ limit: 20, cursor }).subscribe({
      next: (res) => {
        this.ledgerItems.update((items) => [
          ...items,
          ...res.items.map((row) => ledgerItemToHistoryItem(row)),
        ]);
        this.nextCursor.set(res.nextCursor);
        if (advancePage) {
          this.page.update((p) => p + 1);
        }
        this.loadingMore.set(false);
      },
      error: () => {
        this.error.set('Could not load more history.');
        this.loadingMore.set(false);
      },
    });
  }
}