import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import type { MerchantCatalogTier } from '../../services/product.service';
import {
  formatAvailableMerchantTypesLabel,
  getMerchantCatalogTiers,
  getMerchantTierTagLabel,
} from '../../core/utils/product-catalog.util';

@Component({
  selector: 'app-merchant-availability',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div
      class="flex flex-col gap-2 rounded-lg border"
      [class]="containerClass()"
      [attr.aria-label]="summaryLabel()"
      role="group"
    >
      <div class="flex items-center gap-2 min-h-[1.25rem]">
        <i class="pi pi-shop text-mlm-primary text-xs leading-none" aria-hidden="true"></i>
        <span class="font-bold uppercase tracking-widest text-mlm-primary" [class]="headingClass()">
          Merchant stores
        </span>
      </div>

      @if (tiers().length > 0) {
        <div class="flex flex-wrap gap-2">
          @for (tier of tiers(); track tier) {
            <span
              class="inline-flex items-center rounded-full border font-semibold whitespace-nowrap
                     bg-white/80 text-mlm-primary border-mlm-primary/30 shadow-sm"
              [class]="tagClass()"
            >
              {{ tierLabel(tier) }}
            </span>
          }
        </div>
        @if (!compact()) {
          <p class="text-mlm-secondary leading-relaxed" [class]="hintClass()">
            {{ summaryLabel() }}
          </p>
        }
      } @else {
        <span
          class="inline-flex w-fit items-center rounded-full border font-semibold
                 bg-slate-100 text-mlm-secondary border-slate-200"
          [class]="tagClass()"
        >
          Not in merchant stores
        </span>
      }
    </div>
  `,
})
export class MerchantAvailabilityComponent {
  /** Tier list from the product catalog API. */
  availableMerchantTypes = input<readonly MerchantCatalogTier[] | undefined>();

  /** Tighter padding and type on marketplace cards. */
  compact = input(false);

  readonly tiers = computed(() => getMerchantCatalogTiers(this.availableMerchantTypes()));

  readonly summaryLabel = computed(() =>
    formatAvailableMerchantTypesLabel(this.availableMerchantTypes()),
  );

  readonly containerClass = computed(() =>
    this.compact()
      ? 'p-2.5 border-mlm-primary/20 bg-mlm-primary/[0.07]'
      : 'p-3.5 border-mlm-primary/20 bg-mlm-primary/[0.06]',
  );

  readonly headingClass = computed(() => (this.compact() ? 'text-[10px]' : 'text-xs'));

  readonly tagClass = computed(() =>
    this.compact() ? 'px-2.5 py-1 text-[11px]' : 'px-3 py-1.5 text-xs',
  );

  readonly hintClass = computed(() =>
    this.compact() ? 'text-[11px] leading-snug' : 'text-sm',
  );

  tierLabel(tier: MerchantCatalogTier): string {
    return getMerchantTierTagLabel(tier);
  }
}