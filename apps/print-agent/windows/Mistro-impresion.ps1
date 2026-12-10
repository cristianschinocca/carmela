Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[System.Windows.Forms.Application]::EnableVisualStyles()
$form = New-Object System.Windows.Forms.Form
$form.Text = 'Mistro - Prueba de impresion'
$form.Size = New-Object System.Drawing.Size(480, 260)
$form.StartPosition = 'CenterScreen'
$form.FormBorderStyle = 'FixedDialog'
$form.MaximizeBox = $false
$label = New-Object System.Windows.Forms.Label
$label.Text = 'Selecciona una impresora instalada en Windows:'
$label.Location = New-Object System.Drawing.Point(20, 25)
$label.AutoSize = $true
$form.Controls.Add($label)
$list = New-Object System.Windows.Forms.ComboBox
$list.Location = New-Object System.Drawing.Point(20, 55)
$list.Size = New-Object System.Drawing.Size(420, 30)
$list.DropDownStyle = 'DropDownList'
foreach ($printer in [System.Drawing.Printing.PrinterSettings]::InstalledPrinters) { [void]$list.Items.Add($printer) }
if ($list.Items.Count -gt 0) { $list.SelectedIndex = 0 }
$form.Controls.Add($list)
$button = New-Object System.Windows.Forms.Button
$button.Text = 'Imprimir comanda de prueba'
$button.Location = New-Object System.Drawing.Point(20, 105)
$button.Size = New-Object System.Drawing.Size(220, 36)
$button.Enabled = $list.Items.Count -gt 0
$button.Add_Click({
  $document = New-Object System.Drawing.Printing.PrintDocument
  $document.PrinterSettings.PrinterName = [string]$list.SelectedItem
  $document.DocumentName = 'Mistro - Comanda de prueba'
  $document.add_PrintPage({ param($sender, $eventArgs)
    $font = New-Object System.Drawing.Font('Arial', 10)
    try {
      $text = "MISTRO - PRUEBA`n------------------------`nMesa: Prueba`nResponsable: Prueba`n------------------------`n2 x Cafe`n  Nota: Sin azucar`n1 x Tostado`n------------------------"
      $eventArgs.Graphics.DrawString($text, $font, [System.Drawing.Brushes]::Black, 0, 0)
      $eventArgs.HasMorePages = $false
    } finally { $font.Dispose() }
  })
  try {
    $document.Print()
    [System.Windows.Forms.MessageBox]::Show('La comanda se envio a Windows. Verifica que haya salido de la impresora.', 'Mistro') | Out-Null
  } catch {
    [System.Windows.Forms.MessageBox]::Show('No se pudo enviar la prueba. Revisa la impresora y su controlador en Windows.', 'Mistro') | Out-Null
  } finally { $document.Dispose() }
})
$form.Controls.Add($button)
$note = New-Object System.Windows.Forms.Label
$note.Text = 'Esta version solo imprime pruebas; aun no recibe comandas del POS.'
$note.Location = New-Object System.Drawing.Point(20, 165)
$note.Size = New-Object System.Drawing.Size(420, 40)
$form.Controls.Add($note)
[void]$form.ShowDialog()
