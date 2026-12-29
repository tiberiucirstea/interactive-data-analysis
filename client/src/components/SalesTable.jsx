import { formatAmount } from "../format.js";

// Shows a list of sales, one table row per sale.
export default function SalesTable({ sales, money }) {
  return (
    <table>
      <thead>
        <tr>
          <th>Date</th>
          <th>Product</th>
          <th>Category</th>
          <th>City</th>
          <th className="number">Quantity</th>
          <th className="number">{`Amount (${money.currency})`}</th>
        </tr>
      </thead>
      <tbody>
        {sales.map((sale) => (
          <tr key={sale.id}>
            <td>{sale.soldAt}</td>
            <td>{sale.product}</td>
            <td>{sale.category}</td>
            <td>{sale.city}</td>
            <td className="number">{sale.quantity}</td>
            <td className="number">{formatAmount(sale.amount * money.rate)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
