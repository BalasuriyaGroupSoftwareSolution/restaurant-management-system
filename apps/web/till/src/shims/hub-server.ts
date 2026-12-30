/** A browser cannot be the Wi-Fi hub other screens connect to. Kitchen screens use DineFlow Cloud instead. */
export const lanAddresses = (): string[] => [];

export class HubServer {
  readonly running = false;
  readonly port: number | null = null;
  readonly remote = { liveSenders: (): string[] => [], drop: (): void => undefined };
  start(): Promise<void> {
    return Promise.reject(new Error('A website till cannot be the kitchen hub'));
  }
  stop(): Promise<void> {
    return Promise.resolve();
  }
}
