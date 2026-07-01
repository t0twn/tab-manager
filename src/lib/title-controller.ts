export type AliasLookup = (url: string) => Promise<string | undefined>;

export class TitleAliasController {
  private activeAlias: string | undefined;
  private destroyed = false;
  private generation = 0;
  private intervalId: number | undefined;
  private lastNativeTitle: string;
  private lastUrl: string;
  private observedNode: Node | undefined;
  private observer: MutationObserver | undefined;

  constructor(
    private readonly lookupAlias: AliasLookup,
    private readonly documentRef: Document = document,
    private readonly windowRef: Window = window
  ) {
    this.lastNativeTitle = documentRef.title;
    this.lastUrl = windowRef.location.href;
  }

  start(): void {
    this.bindObserver();
    this.windowRef.addEventListener("hashchange", this.handleLocationChange);
    this.windowRef.addEventListener("popstate", this.handleLocationChange);
    this.intervalId = this.windowRef.setInterval(() => {
      if (this.lastUrl !== this.windowRef.location.href) {
        void this.refresh();
      }
    }, 750);
    void this.refresh();
  }

  async refresh(): Promise<void> {
    if (this.destroyed) {
      return;
    }

    const url = this.windowRef.location.href;
    this.lastUrl = url;
    const generation = ++this.generation;
    const nextAlias = await this.lookupAlias(url);

    if (this.destroyed || generation !== this.generation) {
      return;
    }

    if (this.activeAlias && this.documentRef.title !== this.activeAlias) {
      this.lastNativeTitle = this.documentRef.title;
    }

    if (nextAlias) {
      this.activeAlias = nextAlias;
      this.writeTitle(nextAlias);
      return;
    }

    if (this.activeAlias && this.documentRef.title === this.activeAlias) {
      this.writeTitle(this.lastNativeTitle);
    }
    this.activeAlias = undefined;
  }

  destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;
    this.observer?.disconnect();
    if (this.intervalId !== undefined) {
      this.windowRef.clearInterval(this.intervalId);
    }
    this.windowRef.removeEventListener("hashchange", this.handleLocationChange);
    this.windowRef.removeEventListener("popstate", this.handleLocationChange);
    if (this.activeAlias && this.documentRef.title === this.activeAlias) {
      this.writeTitle(this.lastNativeTitle);
    }
  }

  private readonly handleLocationChange = (): void => {
    void this.refresh();
  };

  private bindObserver(): void {
    this.observer?.disconnect();
    this.observer = new MutationObserver(() => {
      if (this.documentRef.head && this.observedNode !== this.documentRef.head) {
        this.bindObserver();
      }
      const currentTitle = this.documentRef.title;
      if (this.activeAlias) {
        if (currentTitle !== this.activeAlias) {
          this.lastNativeTitle = currentTitle;
          this.writeTitle(this.activeAlias);
        }
      } else {
        this.lastNativeTitle = currentTitle;
      }
    });

    this.observedNode =
      this.documentRef.head ?? this.documentRef.documentElement ?? this.documentRef;
    this.observer.observe(this.observedNode, {
      childList: true,
      subtree: true,
      characterData: true
    });
  }

  private writeTitle(title: string): void {
    if (this.documentRef.title !== title) {
      this.documentRef.title = title;
    }
  }
}
