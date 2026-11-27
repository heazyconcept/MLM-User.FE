import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, NavigationEnd, Router, RouterModule } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { MessageService } from 'primeng/api';

import { SkeletonModule } from 'primeng/skeleton';
import { StatusBadgeComponent } from '../../../components/status-badge/status-badge.component';
import { ReferralService, type DownlineItem, type MatrixLevelUser } from '../../../services/referral.service';
import { formatMemberPhone, memberPhoneTelHref } from '../../../utils/member-phone.util';
import { distinctUntilChanged, filter, finalize, map, startWith } from 'rxjs/operators';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

@Component({
  selector: 'app-matrix-level',
  standalone: true,
  imports: [
    CommonModule,
    RouterModule,
    FormsModule,
    SkeletonModule,
    StatusBadgeComponent,
  ],
  templateUrl: './matrix-level.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class MatrixLevelComponent implements OnInit {
  private destroyRef = inject(DestroyRef);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private referralService = inject(ReferralService);
  private messageService = inject(MessageService);

  private debounceHandle: ReturnType<typeof setTimeout> | null = null;
  private requestVersion = 0;

  level = signal<number>(1);
  readonly rootUserId = signal('');
  readonly rootUsername = signal('');
  readonly maxRelativeDepth = signal(13);
  limit = signal<number>(20);
  offset = signal<number>(0);
  isLoading = signal<boolean>(false);
  users = signal<MatrixLevelUser[]>([]);
  totalRecords = signal<number>(0);
  hasNext = signal<boolean>(false);
  errorMessage = signal<string | null>(null);
  searchQuery = signal<string>('');
  private downlineMap = signal<Map<string, DownlineItem>>(new Map());

  readonly formatMemberPhone = formatMemberPhone;
  readonly memberPhoneTelHref = memberPhoneTelHref;

  readonly levelOptions = computed(() =>
    Array.from({ length: this.maxRelativeDepth() }, (_, index) => index + 1),
  );
  readonly pageSizeOptions = [10, 20, 50];
  readonly skeletonRows: MatrixLevelUser[] = Array.from({ length: 6 }, (_, index) => ({
    id: `skeleton-${index}`,
    username: '',
    email: null,
    phone: null,
    joinDate: new Date().toISOString(),
    status: 'UNPAID',
    isDirectReferral: false,
    profilePhotoUrl: null
  }));

  readonly currentPage = computed(() => Math.floor(this.offset() / this.limit()) + 1);
  readonly totalPages = computed(() => Math.max(1, Math.ceil(this.totalRecords() / this.limit())));
  readonly showingFrom = computed(() => (this.totalRecords() === 0 ? 0 : this.offset() + 1));
  readonly showingTo = computed(() => Math.min(this.offset() + this.limit(), this.totalRecords()));
  readonly canGoPrevious = computed(() => this.offset() > 0);
  readonly canGoNext = computed(() => this.hasNext() || this.offset() + this.limit() < this.totalRecords());

  ngOnInit(): void {
    this.loadDownlines();
    this.destroyRef.onDestroy(() => {
      if (this.debounceHandle !== null) clearTimeout(this.debounceHandle);
    });
    this.router.events.pipe(
      filter((event) => event instanceof NavigationEnd),
      startWith(null),
      map(() => ({
        level: this.clampLevel(this.route.snapshot.paramMap.get('level')),
        rootUserId: this.route.snapshot.queryParamMap.get('rootUserId')?.trim() ?? '',
        username: this.route.snapshot.queryParamMap.get('username')?.trim() ?? '',
      })),
      distinctUntilChanged((previous, current) =>
        previous.level === current.level &&
        previous.rootUserId === current.rootUserId &&
        previous.username === current.username,
      ),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe(({ level, rootUserId, username }) => {
      if (rootUserId !== this.rootUserId()) {
        this.maxRelativeDepth.set(13);
        this.searchQuery.set('');
      }
      this.rootUserId.set(rootUserId);
      this.rootUsername.set(rootUserId ? username : '');
      this.level.set(level);
      this.offset.set(0);
      if (this.debounceHandle) {
        clearTimeout(this.debounceHandle);
        this.debounceHandle = null;
      }
      this.loadUsers();
    });
  }

  onLevelChange(event: Event): void {
    const value = Number((event.target as HTMLSelectElement).value);
    if (!Number.isFinite(value) || value === this.level()) {
      return;
    }

    void this.router.navigate(['/network/matrix/level', value], {
      queryParamsHandling: 'preserve',
    });
  }

  onSearchInput(event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.searchQuery.set(value);

    if (this.debounceHandle) {
      clearTimeout(this.debounceHandle);
    }

    this.debounceHandle = setTimeout(() => {
      this.offset.set(0);
      this.loadUsers();
    }, 300);
  }

  onLimitChange(event: Event): void {
    const value = Number((event.target as HTMLSelectElement).value);
    if (!Number.isFinite(value) || value === this.limit()) {
      return;
    }

    this.limit.set(value);
    this.offset.set(0);
    this.loadUsers();
  }

  previousPage(): void {
    if (!this.canGoPrevious()) return;
    this.offset.update((currentOffset) => Math.max(0, currentOffset - this.limit()));
    this.loadUsers();
  }

  nextPage(): void {
    if (!this.canGoNext()) return;
    this.offset.update((currentOffset) => currentOffset + this.limit());
    this.loadUsers();
  }

  goToPage(page: number): void {
    if (page < 1 || page > this.totalPages()) return;
    const nextOffset = (page - 1) * this.limit();
    if (nextOffset === this.offset()) return;
    this.offset.set(nextOffset);
    this.loadUsers();
  }

  loadUsers(): void {
    const requestId = ++this.requestVersion;
    this.isLoading.set(true);
    this.errorMessage.set(null);

    this.referralService
      .getMatrixLevelUsers({
        level: this.level(),
        rootUserId: this.rootUserId() || undefined,
        limit: this.limit(),
        offset: this.offset(),
        search: this.searchQuery().trim() || undefined
      })
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => {
          if (requestId === this.requestVersion) {
            this.isLoading.set(false);
          }
        })
      )
      .subscribe({
        next: (response) => {
          if (requestId !== this.requestVersion) return;

          this.maxRelativeDepth.set(response.data.maxRelativeDepth ?? this.maxRelativeDepth());
          this.users.set(response.data.users);
          this.totalRecords.set(response.data.pagination.totalRecords);
          this.hasNext.set(response.data.pagination.hasNext);
          this.limit.set(response.data.pagination.limit);
          this.offset.set(response.data.pagination.currentOffset);
        },
        error: () => {
          if (requestId !== this.requestVersion) return;

          this.users.set([]);
          this.totalRecords.set(0);
          this.hasNext.set(false);
          this.errorMessage.set('Unable to load this matrix level right now. Please try again.');
          this.messageService.add({
            severity: 'error',
            summary: 'Matrix level unavailable',
            detail: 'Unable to load this matrix level right now.'
          });
        }
      });
  }

  formatStatus(status: string): string {
    if (!status) return 'Unknown';
    if (status === status.toUpperCase()) return status;
    return status.charAt(0).toUpperCase() + status.slice(1).toLowerCase();
  }

  getPackageClass(pkg: string): string {
    if (!pkg) return 'bg-gray-100 text-gray-600';
    switch (pkg.toUpperCase()) {
      case 'DIAMOND': return 'bg-sky-50 text-sky-600';
      case 'RUBY': return 'bg-rose-50 text-rose-600';
      case 'PLATINUM': return 'bg-violet-50 text-violet-600';
      case 'GOLD': return 'bg-amber-50 text-amber-600';
      case 'SILVER': return 'bg-slate-100 text-slate-600';
      case 'NICKEL': return 'bg-stone-100 text-stone-500';
      default: return 'bg-gray-100 text-gray-600';
    }
  }

  getTreeLevel(user: MatrixLevelUser): number | null {
    const downline = this.downlineMap().get(user.id);
    if (downline?.level != null) {
      return Number.isFinite(downline.level) ? Number(downline.level) : null;
    }

    const levelValue = user.level;
    return Number.isFinite(levelValue) ? Number(levelValue) : null;
  }

  getStageLabel(user: MatrixLevelUser): string {
    const downline = this.downlineMap().get(user.id);
    const stageValue = downline?.stage ?? user.stage;
    if (typeof stageValue === 'string' && stageValue.trim()) {
      const trimmed = stageValue.trim();
      if (/entry\s*level/i.test(trimmed)) {
        return 'Stage 1';
      }
      const cleaned = trimmed.replace(/[,\s]*level\s*\d+$/i, '').trim();
      return cleaned.toLowerCase().startsWith('stage')
        ? cleaned
        : `Stage ${cleaned}`;
    }

    if (typeof stageValue === 'number' && Number.isFinite(stageValue)) {
      return `Stage ${stageValue}`;
    }

    if (this.getTreeLevel(user) === 1) {
      return 'Stage 1';
    }

    return '—';
  }

  getLevelLabel(user: MatrixLevelUser): string {
    if (this.rootUserId()) return `Level ${this.level()}`;

    const downline = this.downlineMap().get(user.id);
    const stageValue = downline?.stage ?? user.stage;
    if (typeof stageValue === 'string' && /entry\s*level/i.test(stageValue)) {
      return 'Entry level';
    }

    const levelValue = this.getTreeLevel(user);
    if (levelValue != null) {
      return `Level ${levelValue}`;
    }

    return '—';
  }

  private clampLevel(levelParam: string | null): number {
    const parsed = Number(levelParam ?? 1);
    if (!Number.isFinite(parsed)) return 1;
    return Math.min(13, Math.max(1, Math.trunc(parsed)));
  }

  private loadDownlines(): void {
    this.referralService
      .getDownlines()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((downlines) => {
        const map = new Map<string, DownlineItem>();
        for (const downline of downlines) {
          map.set(downline.id, downline);
        }
        this.downlineMap.set(map);
      });
  }

}
