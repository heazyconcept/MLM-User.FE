import {
  Component,
  inject,
  OnInit,
  ViewChild,
  ChangeDetectionStrategy,
  signal,
  computed,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';
import { MessageService } from 'primeng/api';
import {
  ProductService,
  Product,
  SortOption,
  type MerchantCatalogTier,
} from '../../services/product.service';
import { CartService } from '../../services/cart.service';
import { ProductCardComponent } from './components/product-card.component';
import { FilterBarComponent } from '../../components/filter-bar/filter-bar.component';
import { SkeletonModule } from 'primeng/skeleton';
import { productMatchesMerchantTierFilter } from '../../core/utils/product-catalog.util';
import { getMerchantTypeLabel } from '../../core/utils/merchant-type.util';

export type MarketplaceShopTab = 'browse' | 'merchant-store';

export type MerchantStoreTierFilter = 'all' | MerchantCatalogTier;

@Component({
  selector: 'app-shop',
  standalone: true,
  imports: [
    CommonModule,
    ProductCardComponent,
    FilterBarComponent,
    SkeletonModule
  ],
  templateUrl: './shop.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ShopComponent implements OnInit {
  private productService = inject(ProductService);
  private cartService = inject(CartService);
  private messageService = inject(MessageService);
  private router = inject(Router);

  @ViewChild(FilterBarComponent) filterBarRef?: FilterBarComponent;

  // Signals from service
  categories = this.productService.categories;
  selectedCategory = this.productService.selectedCategory;
  searchQuery = this.productService.searchQuery;
  sortOption = this.productService.sortOption;
  totalProductCount = this.productService.totalProductCount;
  isLoading = this.productService.isLoading;

  // Local state
  searchInput = signal('');
  activeShopTab = signal<MarketplaceShopTab>('browse');
  merchantTierFilter = signal<MerchantStoreTierFilter>('all');

  readonly shopTabs: { id: MarketplaceShopTab; label: string }[] = [
    { id: 'browse', label: 'All products' },
    { id: 'merchant-store', label: 'Merchant store' },
  ];

  readonly merchantTierFilters: { id: MerchantStoreTierFilter; label: string }[] = [
    { id: 'all', label: 'All tiers' },
    { id: 'OLD_REGIONAL', label: getMerchantTypeLabel('OLD_REGIONAL') },
    { id: 'REGIONAL', label: getMerchantTypeLabel('REGIONAL') },
    { id: 'NATIONAL', label: getMerchantTypeLabel('NATIONAL') },
    { id: 'GLOBAL', label: getMerchantTypeLabel('GLOBAL') },
  ];

  products = computed(() => {
    const base = this.productService.filteredProducts();
    if (this.activeShopTab() !== 'merchant-store') {
      return base;
    }
    const tier = this.merchantTierFilter();
    return base.filter((product) => productMatchesMerchantTierFilter(product, tier));
  });

  tabProductCount = computed(() => this.products().length);

  sortOptions = [
    { label: 'Name (A-Z)', value: 'name-asc' as SortOption },
    { label: 'Name (Z-A)', value: 'name-desc' as SortOption },
    { label: 'Price: Low to High', value: 'price-asc' as SortOption },
    { label: 'Price: High to Low', value: 'price-desc' as SortOption },
    { label: 'Highest PV', value: 'pv-desc' as SortOption }
  ];

  skeletonArray = Array(6).fill(0);

  ngOnInit(): void {
    this.productService.loadProducts();
  }

  onCategorySelect(categoryId: string): void {
    this.productService.setCategory(categoryId);
  }

  onSearchChange(value: string): void {
    this.searchInput.set(value);
    this.productService.setSearchQuery(value);
  }

  onSortChange(option: SortOption): void {
    this.productService.setSortOption(option);
  }

  onClearFilters(): void {
    this.searchInput.set('');
    this.productService.clearFilters();
    this.merchantTierFilter.set('all');
  }

  setShopTab(tab: MarketplaceShopTab): void {
    this.activeShopTab.set(tab);
    if (tab === 'browse') {
      this.merchantTierFilter.set('all');
    }
  }

  setMerchantTierFilter(filter: MerchantStoreTierFilter): void {
    this.merchantTierFilter.set(filter);
  }

  shopSubtitle(): string {
    if (this.activeShopTab() === 'merchant-store') {
      return 'Full catalog with merchant store availability by tier';
    }
    return 'Browse products';
  }

  onProductClick(product: Product): void {
    this.router.navigate(['/marketplace', 'product', product.id]);
  }

  onAddToCart(product: Product): void {
    const result = this.cartService.addItem(product, 1);
    if (result.success) {
      this.messageService.add({
        severity: 'success',
        summary: 'Added to cart',
        detail: `${product.name} was added to your cart.`,
        life: 3000,
      });
    } else {
      this.messageService.add({
        severity: 'warn',
        summary: 'Could not add to cart',
        detail: result.message ?? 'This product is unavailable.',
        life: 4000,
      });
    }
  }

  onExploreCategories(): void {
    this.filterBarRef?.scrollCategoriesIntoView();
  }

  formatCurrency(amount: number): string {
    return `₦${amount.toLocaleString('en-US')}`;
  }
}
