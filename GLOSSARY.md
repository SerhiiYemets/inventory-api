# Inventory

Inventory management for a small shop: tracks stock and the warehouse staff who work with it.

## Language

### Access

**User**:
A warehouse staff member who has an account in the API and signs in to use it.
_Avoid_: Worker, Employee, Staff member, Account

### Stock

**Product**:
A kind of goods that the shop keeps in its warehouse and tracks by quantity.
_Avoid_: Item, Good, Article

**SKU**:
The unique code that the shop assigns to a Product to identify it. Letter case does not distinguish SKUs.
_Avoid_: Article number, Product code

**Unit of Measure**:
The unit in which all quantities of a Product are expressed: pieces, kilograms, metres, or litres. Each Product has exactly one.
_Avoid_: UoM, Measure

**Movement**:
A permanent record of a quantity of one Product entering or leaving the warehouse, made by one User. It is either a Receipt or a Write-off, and a mistake in it is corrected by an opposite Movement.
_Avoid_: Transaction, Operation, Stock change

**Receipt**:
A Movement that brings a quantity of a Product into the warehouse. It is not a proof of payment.
_Avoid_: Delivery, Arrival, Incoming

**Write-off**:
A Movement that takes a quantity of a Product out of the warehouse for any reason, including a sale, damage, or a correction.
_Avoid_: Issue, Shipment, Expense, Outgoing

**Stock Balance**:
The quantity of a Product that is in the warehouse now: all its Receipts minus all its Write-offs. It is never negative.
_Avoid_: Stock, Stock level, Remainder, Inventory
