//! Taking an open order over from another till (spec 0008, AC-16).

use pos_types::ErrorBody;
use pos_types::ids::OrderId;
use pos_types::sync::TakeOverRequest;
use pos_types::tauri::{TakeOverOrderArgs, TillOrderSummary};

use super::connect::{SyncError, envelope};
use super::pairing::call_body;
use crate::store::StoreError;
use crate::till::{Signal, Till, rejected};

/// A pull that began before the server agreed does not count, so a second one may be needed.
const PULLS: usize = 3;

fn body(error: &SyncError) -> ErrorBody {
    match error {
        SyncError::Call(error) => call_body(error),
        SyncError::Store(error) => error.to_body(),
    }
}

impl Till {
    /// Makes this till the one that may edit the order. Done only once the server's version of the order is here.
    pub async fn take_over(&self, args: &TakeOverOrderArgs) -> Result<TillOrderSummary, ErrorBody> {
        let (order, user) = (args.order_id, args.user_id);
        self.with_store(move |store| store.check_seller(user))
            .await
            .map_err(|error| error.to_body())?;
        let link = self
            .link()
            .await
            .map_err(|error| body(&error))?
            .ok_or_else(|| rejected("not_paired", "This till is not paired"))?;
        if link.till.revoked {
            return Err(rejected("till_locked", "This till was switched off"));
        }
        let request = TakeOverRequest {
            envelope: envelope(link.till.till_id),
            user_id: args.user_id,
            approved_by_user_id: args.approved_by_user_id,
        };
        let answer = link.client.take_over(&link.token, order, &request).await;
        self.set_online(!matches!(answer, Err(sync_protocol::CallError::Unreachable { .. })));
        answer.map_err(|error| call_body(&error))?;

        self.with_store(move |store| store.refresh_order(order))
            .await
            .map_err(|error| error.to_body())?;
        for _ in 0..PULLS {
            self.pull_once().await.map_err(|error| body(&error))?;
            if let Some(summary) = self.arrived(order).await.map_err(|error| error.to_body())? {
                self.signal(Signal::Orders);
                return Ok(summary);
            }
        }
        Err(rejected(
            "take_over_unfinished",
            "The order has not arrived yet. Try again",
        ))
    }

    /// The order, once the server's version of it is saved here.
    async fn arrived(&self, order: OrderId) -> Result<Option<TillOrderSummary>, StoreError> {
        self.with_store(move |store| {
            if store.awaits_refresh(order)? {
                return Ok(None);
            }
            store.get_order(order).map(|order| Some(order.summary))
        })
        .await
    }
}
