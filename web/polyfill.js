// Android 10 shipped with WebView 74. These fill the newer features the libraries touch.
if (!globalThis.FinalizationRegistry) globalThis.FinalizationRegistry = class { register() {} unregister() {} };
if (!globalThis.WeakRef) globalThis.WeakRef = class { constructor(t) { this.t = t; } deref() { return this.t; } };
if (!String.prototype.replaceAll) String.prototype.replaceAll = function (find, put) {
  return find instanceof RegExp ? this.replace(find, put) : this.split(find).join(put);
};
if (!Array.prototype.at) Array.prototype.at = function (i) { return this[i < 0 ? this.length + i : i]; };
if (!Object.hasOwn) Object.hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
