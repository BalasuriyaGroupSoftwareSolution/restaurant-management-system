/** A web page cannot open a plain network connection, so it cannot talk to a network printer itself. */
export class Socket {
  constructor() {
    throw new Error('A website till cannot reach a network printer directly. Choose "Print from this device".');
  }
}
