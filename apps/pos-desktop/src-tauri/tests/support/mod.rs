//! What the tests against a real API share: the server, a network that can fail, and a till that sells.

mod network;
mod server;
mod shop;

pub use network::{Network, Trouble};
pub use server::Server;
pub use shop::{Machine, pin_of};
