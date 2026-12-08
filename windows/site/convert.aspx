<%@ Page Language="C#" EnableSessionState="False" %>
<script runat="server">
// Saving a schedule as a Microsoft Project .mpp file needs a commercial converter that is not
// included in Workplan Studio. Use Save as XML and open that file in Microsoft Project instead.
void Page_Load(object sender, EventArgs e){
 Response.Cache.SetCacheability(HttpCacheability.NoCache);
 Response.StatusCode=501;Response.TrySkipIisCustomErrors=true;
 Response.ContentType="application/json";
 Response.Write("{\"error\":\"Saving .mpp files is not available. Save as XML and open that file in Microsoft Project.\"}");
}
</script>