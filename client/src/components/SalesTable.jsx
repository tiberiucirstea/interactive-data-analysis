const amountFormat = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// Shows a list of sales, one table row per sale.
export default function SalesTable({ sales }) {
  return (
    <table>
      <thead>
        <tr>
          <th>Date</th>
          <th>Product</th>
          <th>Category</th>
          <th>City</th>
          <th>Quantity</th>
          <th>Amount (RON)</th>
        </tr>
      </thead>
      <tbody>
        {sales.map((sale) => (
          <tr key={sale.id}>
            <td>{sale.soldAt}</td>
            <td>{sale.product}</td>
            <td>{sale.category}</td>
            <td>{sale.city}</td>
            <td>{sale.quantity}</td>
            <td>{amountFormat.format(sale.amount)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
